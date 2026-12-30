import type { Id } from "@open-space/shared/domain";
import { conflict, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { forbidden, ownsAttempt, type Task } from "./task";

// Pause demandée par l'utilisateur (#423) : la session est arrêtée sur l'ordinateur, qui garde la
// conversation. La tâche reste « en cours », sous la même tentative et chez le même agent, mais ne prend
// plus de place. À ne pas confondre avec la limite d'utilisation de Claude (`isUsageLimitPause`).

/** L'utilisateur a mis la tâche en pause : aucune session ne tourne, mais son agent reste pris. */
export const isPaused = (task: Pick<Task, "pausedAt">): boolean => task.pausedAt !== null;

/** `task.paused` : seule la tentative en cours se met en pause ; un rejeu est refusé (donc ignoré). */
export function pauseTask(
  task: Task,
  input: { readonly agentId: Id; readonly attemptId: Id },
  now: number,
): Result<Task, OrganisationError> {
  return task.status === "in_progress" &&
    !isPaused(task) &&
    ownsAttempt(task, input.agentId, input.attemptId)
    ? ok({ ...task, pausedAt: now, updatedAt: now })
    : forbidden("mettre en pause", task);
}

/** Reprise : la tâche reprend une place. Le délai de grâce de la réconciliation repart d'ici. */
export function resumeTask(task: Task, now: number): Result<Task, OrganisationError> {
  if (!isPaused(task) || task.attempt === null) {
    return conflict("task_not_paused", "Cette tâche n'est plus en pause.");
  }
  return ok({
    ...task,
    pausedAt: null,
    attempt: { ...task.attempt, claimedAt: now },
    updatedAt: now,
  });
}
