import type { TaskUsage } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { MAX_TASK_RESULT_LENGTH, isClaimLive, isRunningElsewhere, type Task } from "./task";

// Ce que devient la tâche pendant et à la fin d'un workflow (#73). La tâche reste « En cours » tout
// le long : seuls son agent, son bureau et sa tentative changent d'une étape à l'autre ; elle passe
// « À valider » à la fin. Fonctions pures sur `Task` : la machine à états d'une tâche seule
// (`task.ts`) n'est pas touchée.

type AgentRef = Pick<Agent, "id" | "officeId">;

/** Lancement : une tâche du backlog ou à faire, non engagée auprès du bridge, passe « En cours ». */
export function beginWorkflowTask(
  task: Task,
  agent: AgentRef,
  now: number,
): Result<Task, OrganisationError> {
  if (task.status !== "backlog" && task.status !== "todo") {
    return conflict(
      "invalid_transition",
      "Un workflow se lance sur une tâche du backlog ou à faire.",
    );
  }
  if (isRunningElsewhere(task)) {
    return conflict(
      "task_in_progress",
      "La tâche tourne déjà sur l'ordinateur : en attente de sa fin.",
    );
  }
  if (isClaimLive(task, now)) {
    return conflict("task_claimed", "La tâche vient d'être envoyée à l'ordinateur : réessayez.");
  }
  if (agent.officeId === null) return invalid("agentId", "Cet agent n'a pas de bureau.");
  return ok({
    ...task,
    status: "in_progress",
    agentId: agent.id,
    officeId: agent.officeId,
    attempt: null,
    failure: null,
    result: null,
    resultTruncated: false,
    usage: null,
    feedback: null,
    reviewedResult: null,
    reviewedResultTruncated: false,
    updatedAt: now,
  });
}

/**
 * Étape suivante (ou reprise après une pause) : la tâche passe chez l'agent du rôle, dans son
 * bureau, et attend la répartition (aucune tentative). Son statut ne change pas.
 */
export function advanceWorkflowTask(task: Task, agent: AgentRef, now: number): Task {
  return {
    ...task,
    agentId: agent.id,
    officeId: agent.officeId ?? task.officeId,
    attempt: null,
    failure: null,
    updatedAt: now,
  };
}

/** La répartition réserve l'étape : nouvelle tentative, la tâche reste « En cours ». */
export const claimWorkflowStep = (task: Task, attemptId: string, now: number): Task => ({
  ...task,
  attempt: { id: attemptId, claimedAt: now },
  updatedAt: now,
});

/**
 * Une tâche « En cours » qui attend sa prochaine étape se présente à la répartition comme une
 * tâche à faire : mêmes règles (agent libre, bureau, capacité), sans règle propre au workflow.
 */
export const workflowDispatchView = (task: Task): Task => ({ ...task, status: "todo" });

/** Fin du workflow (terminé ou arrêté) : « À valider », avec le résultat à relire et un éventuel motif. */
export function finishWorkflowTask(
  task: Task,
  input: {
    result: string | null;
    resultTruncated: boolean;
    /** Motif affiché en retour de relecture (trop de corrections, arrêt). */
    feedback: string | null;
    usage: TaskUsage | null;
  },
  now: number,
): Task {
  const result = input.result === null ? null : input.result.slice(0, MAX_TASK_RESULT_LENGTH);
  return {
    ...task,
    status: "review",
    result,
    resultTruncated:
      result !== null && (input.resultTruncated || result.length < (input.result?.length ?? 0)),
    usage: input.usage,
    feedback: input.feedback,
    reviewedResult: null,
    reviewedResultTruncated: false,
    // Workflow arrêté pendant une question (#327) : elle est abandonnée avec lui.
    pendingQuestion: null,
    failure: null,
    attempt: null,
    updatedAt: now,
  };
}

/** Somme de deux consommations (étapes successives) ; une consommation absente ne compte pas. */
export function addUsage(current: TaskUsage | null, extra: TaskUsage | null): TaskUsage | null {
  if (current === null) return extra;
  if (extra === null) return current;
  return {
    inputTokens: current.inputTokens + extra.inputTokens,
    outputTokens: current.outputTokens + extra.outputTokens,
    cacheReadInputTokens: current.cacheReadInputTokens + extra.cacheReadInputTokens,
    cacheCreationInputTokens: current.cacheCreationInputTokens + extra.cacheCreationInputTokens,
    costUsd: current.costUsd + extra.costUsd,
    durationMs: current.durationMs + extra.durationMs,
    numTurns: current.numTurns + extra.numTurns,
  };
}
