import type {
  Id,
  TaskFailureReason,
  TaskRejectionReason,
  TaskUsage,
} from "@open-space/shared/domain";
import { taskActivity, type ActivityDraft } from "./activity";
import type { OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { completeTask, failTask, rejectTask, startTask, type Task } from "./task";

/** Fin ou début de session relayé depuis le bridge (traduit du DTO par l'interface). */
export type TaskLifecycleEvent =
  | { readonly type: "started"; readonly taskId: Id; readonly agentId: Id }
  | {
      readonly type: "completed";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly result: string;
      readonly resultTruncated: boolean;
      readonly usage: TaskUsage;
    }
  | {
      readonly type: "failed";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly reason: TaskFailureReason;
      readonly message: string;
      readonly usage: TaskUsage | null;
    }
  | {
      readonly type: "rejected";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly reason: TaskRejectionReason;
      readonly message: string;
    };

export type LifecycleOutcome =
  | { readonly outcome: "applied"; readonly task: Task; readonly entry: ActivityDraft }
  | { readonly outcome: "ignored" };

function transition(
  task: Task,
  event: TaskLifecycleEvent,
  now: number,
): Result<Task, OrganisationError> {
  switch (event.type) {
    case "started":
      return startTask(task, event.agentId, now);
    case "completed":
      return completeTask(task, event, now);
    case "failed":
      return failTask(task, event, now);
    case "rejected":
      return rejectTask(task, event, now);
  }
}

/**
 * Applique un événement du bridge de façon idempotente : si la garde de la machine à états ne tient
 * pas (doublon d'un autre onglet, tâche remise à faire, autre agent), il est **ignoré** sans erreur.
 * Seule une consommation invalide refuse l'événement.
 */
export function applyTaskLifecycleEvent(
  task: Task,
  event: TaskLifecycleEvent,
  now: number,
): Result<LifecycleOutcome, OrganisationError> {
  const next = transition(task, event, now);
  if (!next.ok) {
    return next.error.code === "invalid_transition" ? ok({ outcome: "ignored" }) : next;
  }
  const detail = event.type === "failed" || event.type === "rejected" ? event.reason : undefined;
  const entry = taskActivity(`task.${event.type}`, next.value, now, detail);
  return ok({ outcome: "applied", task: next.value, entry });
}
