import type { TaskUsage } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import type { Id } from "@open-space/shared/domain";
import {
  MAX_TASK_RESULT_LENGTH,
  isClaimLive,
  isRunningElsewhere,
  releaseToGroup,
  type Task,
} from "./task";
import { hasLiveAttempt, stepAbandoned, type WorkflowRun } from "./workflow-run";

// Ce que devient la tâche pendant et à la fin d'un workflow (#73). La tâche reste « En cours » tout
// le long : seuls son agent, son bureau et sa tentative changent d'une étape à l'autre ; elle passe
// « À valider » à la fin. Fonctions pures sur `Task` : la machine à états d'une tâche seule
// (`task.ts`) n'est pas touchée.

type AgentRef = Pick<Agent, "id" | "officeId">;

/** Étape d'un groupe (#417) : personne ne la tient tant que la répartition n'a pas choisi, sauf reprise. */
export interface GroupHolder {
  readonly groupId: Id;
  readonly officeId: Id;
  /** Membre à qui l'étape revient (boucle) ; `null` : n'importe quel membre. */
  readonly agentId: Id | null;
}

/** Qui tient l'étape : un agent, ou un groupe dont l'agent sera choisi quand elle démarrera. */
export type StepHolder = AgentRef | GroupHolder;

const heldBy = (holder: StepHolder): Pick<Task, "agentId" | "groupId"> =>
  "groupId" in holder
    ? { agentId: holder.agentId, groupId: holder.groupId }
    : { agentId: holder.id, groupId: null };

/** Lancement : une tâche du backlog ou à faire, non engagée auprès du bridge, passe « En cours ». */
export function beginWorkflowTask(
  task: Task,
  holder: StepHolder,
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
  if (holder.officeId === null) return invalid("agentId", "Cet agent n'a pas de bureau.");
  return ok({
    ...task,
    status: "in_progress",
    ...heldBy(holder),
    officeId: holder.officeId,
    attempt: null,
    pausedAt: null,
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
 * Étape suivante (ou reprise après une pause) : la tâche passe chez l'agent ou le groupe de l'étape, dans
 * son bureau, et attend la répartition (aucune tentative). Son statut ne change pas.
 */
export function advanceWorkflowTask(task: Task, holder: StepHolder, now: number): Task {
  return {
    ...task,
    ...heldBy(holder),
    officeId: holder.officeId ?? task.officeId,
    attempt: null,
    pausedAt: null,
    failure: null,
    updatedAt: now,
  };
}

/** La répartition réserve l'étape pour `agentId` : nouvelle tentative, la tâche reste « En cours ». */
export const claimWorkflowStep = (
  task: Task,
  attemptId: string,
  now: number,
  agentId: Id | null = task.agentId,
): Task => ({
  ...task,
  agentId,
  attempt: { id: attemptId, claimedAt: now },
  pausedAt: null,
  updatedAt: now,
});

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
    pausedAt: null,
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

/**
 * Étape réservée, jamais démarrée, dont la réservation a expiré : l'étape retourne en attente de
 * répartition (`stepAbandoned`) et la tâche perd sa tentative (une étape de groupe revient au
 * groupe, #417). `null` si rien n'est à libérer : une session démarrée n'est jamais abandonnée ici.
 */
export function abandonStaleStep(
  task: Task,
  run: WorkflowRun,
  now: number,
): { readonly task: Task; readonly run: WorkflowRun } | null {
  if (!hasLiveAttempt(run) || task.attempt === null || isClaimLive(task, now)) return null;
  if (run.history.at(-1)?.launchedAt != null) return null;
  return {
    task: { ...releaseToGroup(task), attempt: null, pausedAt: null, updatedAt: now },
    run: stepAbandoned(run, now),
  };
}
