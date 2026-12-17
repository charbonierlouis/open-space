import {
  AGENT_ACTION_TIMEOUT_MS,
  type AgentActionOutcome,
  type AgentTaskCreation,
  type Id,
} from "@open-space/shared/domain";
import { AgentActionRound } from "../domain/organisation/agent-action-round";
import { describeCreatedTask } from "../domain/organisation/describe-organisation";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import type { TaskCreationBudget } from "../domain/organisation/task-creation-budget";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { AgentActionAudience } from "./ports/agent-action-audience";
import type { OrganisationToolResult } from "./ports/agent-session-launcher";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { IdGenerator } from "./ports/id-generator";
import type { Scheduler } from "./ports/scheduler";

/** Effet d'une réponse d'un onglet (`agent.action_result`). */
export type AgentActionAnswer = "accepted" | "ignored" | "invalid";

interface PendingAction {
  requestId: Id;
  session: AgentSession;
  action: AgentTaskCreation;
  round: AgentActionRound;
  context: OrganisationContext;
  /** Conclut la demande (première source gagnante) : annule le délai, rend le résultat à l'agent. */
  settle(result: OrganisationToolResult): void;
}

const REFUSED_PREFIX = "Création de tâche refusée";

/**
 * Actions d'organisation demandées par les agents (#212) : diffusion aux onglets v23, attente de la
 * première réponse définitive, délai, rejeu à une nouvelle connexion et annulation en fin de
 * session. Une seule action en attente par session. Le bridge n'a pas de stockage : le site et le
 * serveur exécutent, le bridge ne fait que relayer et rendre le résultat au modèle.
 */
export class AgentActionDesk {
  private readonly pending = new Map<Id, PendingAction>();

  constructor(
    private readonly deps: {
      publisher: DomainEventPublisher;
      scheduler: Scheduler;
      ids: IdGenerator;
      audience: AgentActionAudience;
    },
  ) {}

  /**
   * Émet l'action (déjà validée) et attend son issue. Refus immédiats, sans rien émettre ni
   * décompter : session terminée, autre action en attente, budget épuisé, aucune connexion v23.
   */
  request(
    session: AgentSession,
    context: OrganisationContext,
    budget: TaskCreationBudget,
    action: AgentTaskCreation,
  ): Promise<OrganisationToolResult> {
    const fail = (message: string) =>
      Promise.resolve<OrganisationToolResult>({ ok: false, message });
    if (session.finished) return fail("La tâche est terminée : plus aucune demande possible.");
    if (this.isWaiting(session)) {
      return fail("Une autre demande de création est déjà en cours : attends son résultat.");
    }
    if (budget.remaining <= 0) {
      return fail(
        "Tu n'as plus de création de tâche possible depuis cette tâche (budget épuisé) : poursuis ton travail.",
      );
    }
    const { publisher, scheduler, ids, audience } = this.deps;
    const recipients = audience.connections();
    if (recipients.length === 0) {
      return fail(
        "Aucun onglet de l'application n'est connecté : la tâche n'a pas été créée. Poursuis ta tâche et signale-le dans ton résultat.",
      );
    }
    budget.spend();
    const requestId = ids.newRequestId();
    return new Promise<OrganisationToolResult>((resolve) => {
      const cancelTimer = scheduler.schedule(AGENT_ACTION_TIMEOUT_MS, () =>
        settle({
          ok: false,
          message:
            "Aucune réponse de l'application sous 30 secondes : la tâche a peut-être été créée. Ne la recrée pas ; poursuis ta tâche et signale-le dans ton résultat.",
        }),
      );
      let done = false;
      const settle = (result: OrganisationToolResult): void => {
        if (done) return;
        done = true;
        cancelTimer();
        this.pending.delete(requestId);
        resolve(result);
      };
      this.pending.set(requestId, {
        requestId,
        session,
        action,
        round: new AgentActionRound(action.kind, recipients),
        context,
        settle,
      });
      publisher.publish({
        kind: "AgentActionRequested",
        requestId,
        taskId: session.taskId,
        attemptId: session.attemptId,
        agentId: session.agentId,
        action,
      });
    });
  }

  /** Réponse d'un onglet : la première réponse définitive gagne ; requestId inconnu : ignoré. */
  answer(connectionId: string, requestId: Id, outcome: AgentActionOutcome): AgentActionAnswer {
    const entry = this.pending.get(requestId);
    if (!entry) return "ignored";
    const answer = entry.round.answer(connectionId, outcome);
    if (answer.kind === "invalid") return "invalid";
    if (answer.kind === "settled") entry.settle(toToolResult(answer.outcome, entry.context));
    return "accepted";
  }

  /** Rejoue les demandes en attente à une connexion qui vient de s'authentifier (v23 ou plus). */
  replayTo(connectionId: string, to: DomainEventPublisher): void {
    for (const entry of this.pending.values()) {
      entry.round.addRecipient(connectionId);
      to.publish({
        kind: "AgentActionRequested",
        requestId: entry.requestId,
        taskId: entry.session.taskId,
        attemptId: entry.session.attemptId,
        agentId: entry.session.agentId,
        action: entry.action,
      });
    }
  }

  /** Une connexion est fermée : elle n'est plus attendue. */
  connectionClosed(connectionId: string): void {
    for (const entry of [...this.pending.values()]) {
      const answer = entry.round.removeRecipient(connectionId);
      if (answer.kind === "settled") entry.settle(toToolResult(answer.outcome, entry.context));
    }
  }

  /** La session est terminée ou interrompue : sa demande est annulée (une réponse tardive est ignorée). */
  cancelAllFor(session: AgentSession): void {
    for (const entry of [...this.pending.values()]) {
      if (entry.session === session) {
        entry.settle({
          ok: false,
          message: "La tâche est terminée ou interrompue : la demande a été annulée.",
        });
      }
    }
  }

  private isWaiting(session: AgentSession): boolean {
    return [...this.pending.values()].some((entry) => entry.session === session);
  }
}

/** Issue de l'onglet → résultat d'outil rendu au modèle (créée : confirmation ; refus : erreur d'outil). */
function toToolResult(
  outcome: AgentActionOutcome,
  context: OrganisationContext,
): OrganisationToolResult {
  if (outcome.status === "done") {
    return { ok: true, text: describeCreatedTask(outcome.result, context) };
  }
  if (outcome.code === "unavailable") {
    return {
      ok: false,
      message:
        "L'application ne parvient pas à joindre le serveur : la tâche n'a pas été créée. Poursuis ta tâche et signale-le dans ton résultat.",
    };
  }
  return { ok: false, message: `${REFUSED_PREFIX} : ${outcome.message}` };
}
