import {
  AGENT_ACTION_TIMEOUT_MS,
  PROTOCOL_VERSION,
  agentActionProtocolVersion,
  type AgentAction,
  type AgentActionOutcome,
  type Id,
} from "@open-space/shared/domain";
import { AgentActionRound } from "../domain/organisation/agent-action-round";
import { isResultForAction } from "../domain/organisation/agent-action-result";
import {
  describeCreatedTask,
  describeCreatedWorkflow,
  describeStartedWorkflow,
} from "../domain/organisation/describe-organisation";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import type { TaskCreationBudget } from "../domain/organisation/task-creation-budget";
import type { WorkflowSession } from "../domain/organisation/workflow-session";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { AgentActionAudience } from "./ports/agent-action-audience";
import type { OrganisationToolResult } from "./ports/agent-session-launcher";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { IdGenerator } from "./ports/id-generator";
import type { Scheduler } from "./ports/scheduler";

/**
 * Effet d'une réponse d'un onglet (`agent.action_result`) : `invalid` (résultat incohérent avec la
 * demande, qui reste en attente) ; `unsupported` (connexion de version inférieure à celle de
 * l'action : elle ne l'a jamais reçue, sa réponse ne compte pas).
 */
export type AgentActionAnswer = "accepted" | "ignored" | "invalid" | "unsupported";

interface PendingAction {
  requestId: Id;
  session: AgentSession;
  action: AgentAction;
  round: AgentActionRound;
  context: OrganisationContext;
  workflows: WorkflowSession | undefined;
  budget: TaskCreationBudget;
  /** Conclut la demande (première source gagnante) : annule le délai, rend le résultat à l'agent. */
  settle(result: OrganisationToolResult): void;
}

/** Vocabulaire des messages rendus au modèle, selon la sorte de l'action. */
interface Wording {
  refusedPrefix: string;
  /** Aucune connexion éligible : rien n'a été fait. */
  notDone: string;
  /** Délai dépassé ou serveur injoignable : l'action a peut-être abouti. */
  maybeDone: string;
}

/**
 * Refus définitif du serveur (hors `unavailable`, où l'action a pu aboutir) : rien n'a été fait, les
 * unités de budget décomptées à l'émission sont rendues pour que le modèle puisse corriger.
 */
function refundOnDefinitiveRefusal(
  outcome: AgentActionOutcome,
  entry: PendingAction,
  budget: TaskCreationBudget,
): void {
  if (outcome.status !== "refused" || outcome.code === "unavailable") return;
  const { action, workflows } = entry;
  if (action.kind === "create_task") budget.refund();
  if (action.kind === "create_workflow") workflows?.refundCreation();
  if (
    action.kind === "start_workflow" ||
    (action.kind === "create_task" && action.workflowId !== undefined)
  ) {
    workflows?.refundStart();
  }
}

function wordingOf(action: AgentAction): Wording {
  switch (action.kind) {
    case "create_task":
      return {
        refusedPrefix: "Création de tâche refusée",
        notDone: "la tâche n'a pas été créée",
        maybeDone: "la tâche a peut-être été créée. Ne la recrée pas",
      };
    case "create_workflow":
      return {
        refusedPrefix: "Création de workflow refusée",
        notDone: "le workflow n'a pas été créé",
        maybeDone: "le workflow a peut-être été créé. Ne le recrée pas (list_workflows)",
      };
    case "start_workflow":
      return {
        refusedPrefix: "Lancement de workflow refusé",
        notDone: "le workflow n'a pas été lancé",
        maybeDone: "le workflow a peut-être été lancé. Ne le relance pas",
      };
  }
}

/** Budget épuisé pour cette action ? Message rendu au modèle, ou `null` si elle est permise. */
function budgetRefusal(
  action: AgentAction,
  budget: TaskCreationBudget,
  workflows: WorkflowSession | undefined,
): string | null {
  const noWorkflow = "Les workflows ne sont pas ouverts à cette tâche : poursuis ton travail.";
  const noStart =
    "Tu n'as plus de lancement de workflow possible depuis cette tâche (budget épuisé) : poursuis ton travail.";
  switch (action.kind) {
    case "create_task":
      if (budget.remaining <= 0) {
        return "Tu n'as plus de création de tâche possible depuis cette tâche (budget épuisé) : poursuis ton travail.";
      }
      if (action.workflowId === undefined) return null;
      if (workflows === undefined) return noWorkflow;
      return workflows.remainingStarts <= 0 ? noStart : null;
    case "create_workflow":
      if (workflows === undefined) return noWorkflow;
      return workflows.remainingCreations <= 0
        ? "Tu n'as plus de création de workflow possible depuis cette tâche (budget épuisé) : poursuis ton travail."
        : null;
    case "start_workflow":
      if (workflows === undefined) return noWorkflow;
      return workflows.remainingStarts <= 0 ? noStart : null;
  }
}

/**
 * Actions d'organisation demandées par les agents (#212, #213) : diffusion aux onglets de version
 * suffisante (`agentActionProtocolVersion`), attente de la première réponse définitive, délai, rejeu à une nouvelle connexion et annulation en fin de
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
   * décompter ; un refus définitif du serveur (hors `unavailable`) rend les unités décomptées : session terminée, autre action en attente, budget épuisé, aucune connexion de la
   * version requise. Un `create_task` avec `workflowId` consomme une création de tâche ET un
   * lancement ; `workflows` porte les budgets et la liste des workflows de la session.
   */
  request(
    session: AgentSession,
    context: OrganisationContext,
    budget: TaskCreationBudget,
    action: AgentAction,
    workflows?: WorkflowSession,
  ): Promise<OrganisationToolResult> {
    const wording = wordingOf(action);
    const fail = (message: string) =>
      Promise.resolve<OrganisationToolResult>({ ok: false, message });
    if (session.finished) return fail("La tâche est terminée : plus aucune demande possible.");
    if (this.isWaiting(session)) {
      return fail("Une autre demande de création est déjà en cours : attends son résultat.");
    }
    const exhausted = budgetRefusal(action, budget, workflows);
    if (exhausted !== null) return fail(exhausted);
    const { publisher, scheduler, ids, audience } = this.deps;
    const recipients = audience.connections(agentActionProtocolVersion(action));
    if (recipients.length === 0) {
      return fail(
        `Aucun onglet de l'application compatible n'est connecté : ${wording.notDone}. Poursuis ta tâche et signale-le dans ton résultat.`,
      );
    }
    if (action.kind === "create_task") budget.spend();
    if (action.kind === "create_workflow") workflows?.spendCreation();
    if (
      action.kind === "start_workflow" ||
      (action.kind === "create_task" && action.workflowId !== undefined)
    ) {
      workflows?.spendStart();
    }
    const requestId = ids.newRequestId();
    return new Promise<OrganisationToolResult>((resolve) => {
      const cancelTimer = scheduler.schedule(AGENT_ACTION_TIMEOUT_MS, () =>
        settle({
          ok: false,
          message: `Aucune réponse de l'application sous 30 secondes : ${wording.maybeDone} ; poursuis ta tâche et signale-le dans ton résultat.`,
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
        workflows,
        budget,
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

  /**
   * Réponse d'un onglet (`protocolVersion` : version négociée par sa connexion) : la première
   * réponse définitive gagne ; requestId inconnu : ignoré ; connexion trop ancienne pour l'action
   * (elle ne l'a jamais reçue) : `unsupported` ; résultat incohérent avec la demande : `invalid`.
   */
  answer(
    connectionId: string,
    requestId: Id,
    outcome: AgentActionOutcome,
    protocolVersion: number = PROTOCOL_VERSION,
  ): AgentActionAnswer {
    const entry = this.pending.get(requestId);
    if (!entry) return "ignored";
    if (protocolVersion < agentActionProtocolVersion(entry.action)) return "unsupported";
    if (outcome.status === "done" && !isResultForAction(entry.action, outcome.result)) {
      return "invalid";
    }
    const answer = entry.round.answer(connectionId, outcome);
    if (answer.kind === "invalid") return "invalid";
    if (answer.kind === "settled") this.settleWith(entry, answer.outcome);
    return "accepted";
  }

  /**
   * Rejoue les demandes en attente à une connexion qui vient de s'authentifier, si sa version
   * négociée (`protocolVersion`) suffit à l'action : une action v24 n'est jamais rejouée à une v23.
   */
  replayTo(
    connectionId: string,
    to: DomainEventPublisher,
    protocolVersion: number = PROTOCOL_VERSION,
  ): void {
    for (const entry of this.pending.values()) {
      if (protocolVersion < agentActionProtocolVersion(entry.action)) continue;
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
      if (answer.kind === "settled") this.settleWith(entry, answer.outcome);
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

  private settleWith(entry: PendingAction, outcome: AgentActionOutcome): void {
    refundOnDefinitiveRefusal(outcome, entry, entry.budget);
    entry.settle(toToolResult(outcome, entry));
  }

  private isWaiting(session: AgentSession): boolean {
    return [...this.pending.values()].some((entry) => entry.session === session);
  }
}

/**
 * Issue de l'onglet → résultat d'outil rendu au modèle (réussie : confirmation ; refus : erreur
 * d'outil, avec le message du serveur pour qu'il corrige). Un workflow créé est mémorisé dans la
 * session (`list_workflows`, `start_workflow`).
 */
function toToolResult(outcome: AgentActionOutcome, entry: PendingAction): OrganisationToolResult {
  const { action, context, workflows } = entry;
  if (outcome.status === "done") {
    const { result } = outcome;
    switch (result.kind) {
      case "create_task":
        return { ok: true, text: describeCreatedTask(result, context, workflows?.created) };
      case "create_workflow": {
        const name = action.kind === "create_workflow" ? action.name : result.workflowId;
        workflows?.recordCreated(result.workflowId, name);
        return { ok: true, text: describeCreatedWorkflow(result, name) };
      }
      case "start_workflow":
        return { ok: true, text: describeStartedWorkflow(result, context, workflows?.created) };
    }
  }
  const wording = wordingOf(action);
  if (outcome.code === "unavailable") {
    return {
      ok: false,
      message: `L'application ne parvient pas à joindre le serveur : ${wording.notDone}. Poursuis ta tâche et signale-le dans ton résultat.`,
    };
  }
  return { ok: false, message: `${wording.refusedPrefix} : ${outcome.message}` };
}
