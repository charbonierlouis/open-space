import { CEO_DECISION_TIMEOUT_MS, type CeoFailureReason, type Id } from "@open-space/shared/domain";
import { validateCeoDecision } from "../domain/ceo/ceo-decision";
import type { CeoRequest } from "../domain/ceo/ceo-request";
import type { CeoAnswer, CeoDecider } from "./ports/ceo-decider";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";

export interface DecideCeoDeps {
  decider: CeoDecider;
  publisher: DomainEventPublisher;
  scheduler: Scheduler;
  logger: Logger;
}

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
    try {
      const outcome = await this.run(request, abort);
      this.conclude(request, outcome);
    } finally {
      this.current = undefined;
    }
  }

  /** Arrête la décision en cours (arrêt du bridge) ; sans effet s'il n'y en a pas. */
  abort(): void {
    this.current?.abort();
  }

  private run(request: CeoRequest, abort: AbortController): Promise<Outcome> {
    return new Promise<Outcome>((resolve) => {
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
      pending
        .then(
          (answer) => resolve({ kind: "answer", answer }),
          (error: unknown) => resolve({ kind: "error", error }),
        )
        .finally(cancelTimer);
    });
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
        this.fail(requestId, taskId, "execution_error", "la session du CEO a échoué");
        return;
      case "answer": {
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
