import { CEO_DECISION_TIMEOUT_MS, type CeoFailureReason, type Id } from "@open-space/shared/domain";
import { validateCeoDecision } from "../domain/ceo/ceo-decision";
import type { CeoRequest } from "../domain/ceo/ceo-request";
import { isNotSignedInError, NOT_SIGNED_IN_MESSAGE } from "../domain/sessions/not-signed-in";
import type { CeoAnswer, CeoDecider } from "./ports/ceo-decider";
import type { ClaudeAuthHealth } from "./ports/claude-auth-health";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";

export interface DecideCeoDeps {
  decider: CeoDecider;
  publisher: DomainEventPublisher;
  scheduler: Scheduler;
  logger: Logger;
  /** Authentification refusée retenue (#216). */
  authHealth?: ClaudeAuthHealth;
}

/** Plafond de l'attente de fermeture d'une session abandonnée (timeout, arrêt), avant libération du verrou. */
export const CEO_ABANDON_GRACE_MS = 10_000;

/** Fin d'une session de décision, avant validation de la réponse. */
type Outcome =
  | { kind: "answer"; answer: CeoAnswer }
  | { kind: "error"; error: unknown }
  | { kind: "timeout" }
  | { kind: "aborted" };

/**
 * Cas d'usage « décider » : fait trancher le CEO pour une tâche. Une seule décision à la fois ;
 * chaque décision démarrée se termine par exactement un `CeoDecided` ou `CeoFailed`. Elle ne passe
 * ni par le pool de sessions (pas de capacité consommée) ni par le snapshot.
 */
export class DecideCeo {
  private current: AbortController | undefined;

  constructor(private readonly deps: DecideCeoDeps) {}

  /** Refus d'une demande mal formée : aucune session, aucun `CeoThinking`. */
  reject(requestId: Id, taskId: Id, message: string): void {
    this.fail(requestId, taskId, "invalid_request", message);
  }

  async execute(request: CeoRequest): Promise<void> {
    const { requestId } = request;
    const taskId = request.task.id;
    if (this.current) {
      this.fail(requestId, taskId, "ceo_busy", "le CEO est déjà en train de décider");
      return;
    }
    const abort = new AbortController();
    this.current = abort;
    this.deps.publisher.publish({ kind: "CeoThinking", requestId, taskId });
    const run = this.run(request, abort);
    let abandoned = false;
    try {
      const outcome = await run.outcome;
      abandoned = outcome.kind === "timeout" || outcome.kind === "aborted";
      this.conclude(request, outcome);
    } finally {
      if (abandoned) this.releaseWhenSettled(abort, run.settled);
      else this.release(abort);
    }
  }

  /**
   * Session abandonnée : `decide()` peut encore se fermer. Le verrou reste pris jusqu'à sa fin réelle,
   * avec un plafond pour ne pas bloquer le CEO si elle ne se termine jamais.
   */
  private releaseWhenSettled(abort: AbortController, settled: Promise<void>): void {
    const cancelGrace = this.deps.scheduler.schedule(CEO_ABANDON_GRACE_MS, () =>
      this.release(abort),
    );
    void settled.then(() => {
      cancelGrace();
      this.release(abort);
    });
  }

  /** Libère le verrou, sauf s'il appartient déjà à une autre décision. */
  private release(abort: AbortController): void {
    if (this.current === abort) this.current = undefined;
  }

  /** Vrai tant qu'une décision est en cours (jusqu'à la fin réelle de la session du CEO, #81). */
  get busy(): boolean {
    return this.current !== undefined;
  }

  /** Arrête la décision en cours (arrêt du bridge) ; sans effet s'il n'y en a pas. */
  abort(): void {
    this.current?.abort();
  }

  /** `outcome` : première issue ; `settled` : fin réelle de `decide()` (jamais rejetée). */
  private run(
    request: CeoRequest,
    abort: AbortController,
  ): { outcome: Promise<Outcome>; settled: Promise<void> } {
    let settled: Promise<void> = Promise.resolve();
    const outcome = new Promise<Outcome>((resolve) => {
      const cancelTimer = this.deps.scheduler.schedule(CEO_DECISION_TIMEOUT_MS, () => {
        resolve({ kind: "timeout" });
        abort.abort();
      });
      abort.signal.addEventListener("abort", () => resolve({ kind: "aborted" }), { once: true });
      // La première issue l'emporte : une réponse tardive après timeout est ignorée.
      let pending: Promise<CeoAnswer>;
      try {
        pending = this.deps.decider.decide(request, abort.signal);
      } catch (error) {
        pending = Promise.reject(error);
      }
      settled = pending
        .then(
          (answer) => resolve({ kind: "answer", answer }),
          (error: unknown) => resolve({ kind: "error", error }),
        )
        .finally(cancelTimer);
    });
    return { outcome, settled };
  }

  private conclude(request: CeoRequest, outcome: Outcome): void {
    const { requestId } = request;
    const taskId = request.task.id;
    switch (outcome.kind) {
      case "timeout":
        this.fail(requestId, taskId, "timeout", "le CEO n'a pas répondu à temps");
        return;
      case "aborted":
        this.fail(requestId, taskId, "execution_error", "décision interrompue");
        return;
      case "error":
        // Message fixe côté app ; la cause (SDK, réseau, authentification) reste dans le journal.
        this.deps.logger.error(`[ceo] échec de la décision ${requestId}`, outcome.error);
        if (isNotSignedInError(outcome.error)) {
          void this.deps.authHealth?.rejected();
          this.fail(requestId, taskId, "not_signed_in", NOT_SIGNED_IN_MESSAGE);
          return;
        }
        this.fail(requestId, taskId, "execution_error", "la session du CEO a échoué");
        return;
      case "answer": {
        this.deps.authHealth?.accepted();
        const teamIds = request.team.map((member) => member.agentId);
        const verdict = validateCeoDecision(outcome.answer.raw, teamIds);
        if (!verdict.ok) {
          this.fail(
            requestId,
            taskId,
            "invalid_decision",
            `réponse du CEO invalide : ${verdict.message}`,
          );
          return;
        }
        this.deps.publisher.publish({
          kind: "CeoDecided",
          requestId,
          taskId,
          decision: verdict.decision,
          ...(outcome.answer.usage ? { usage: outcome.answer.usage } : {}),
        });
      }
    }
  }

  private fail(requestId: Id, taskId: Id, reason: CeoFailureReason, message: string): void {
    this.deps.publisher.publish({ kind: "CeoFailed", requestId, taskId, reason, message });
  }
}
