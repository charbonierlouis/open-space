import type { Id, StepVerdict, TaskFailureReason, TaskUsage } from "@open-space/shared/domain";
import { taskActivity, type ActivityDraft } from "./activity";
import type { OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import type { Agent } from "./agent";
import {
  adoptRunningTask,
  completeTask,
  failTask,
  rejectTask,
  startTask,
  type RejectionReason,
  type Task,
} from "./task";
import { pauseTask } from "./task-pause";
import { askQuestion } from "./task-question";

/** Fin ou début de session relayé depuis le bridge (traduit du DTO par l'interface). */
export type TaskLifecycleEvent =
  | {
      readonly type: "started";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly attemptId: Id;
    }
  | {
      readonly type: "completed";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly attemptId: Id;
      readonly result: string;
      readonly resultTruncated: boolean;
      readonly usage: TaskUsage;
      /** Verdict d'une étape de contrôle (#72) ; absent pour une étape de travail. */
      readonly verdict?: StepVerdict;
      /**
       * Livrables rapportés par le bridge (#124), NON FIABLES : le cas d'usage les revalide un à un
       * (`selectDeliverables`) ; ils ne portent que des métadonnées, jamais de contenu.
       */
      readonly deliverables?: readonly unknown[];
    }
  | {
      readonly type: "failed";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly attemptId: Id;
      readonly reason: TaskFailureReason;
      readonly message: string;
      readonly usage: TaskUsage | null;
    }
  | {
      readonly type: "rejected";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly attemptId: Id;
      readonly reason: RejectionReason;
      readonly message: string;
    }
  /** L'agent pose une question (#327) : la tentative est finie, la tâche attend une réponse. */
  | {
      readonly type: "question";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly attemptId: Id;
      readonly question: string;
    }
  /**
   * L'ordinateur a mis la session en pause (#423). La reprise n'est pas un événement : elle passe par le
   * serveur, qui réserve la place (`ResumePausedTask`).
   */
  | {
      readonly type: "paused";
      readonly taskId: Id;
      readonly agentId: Id;
      readonly attemptId: Id;
    };

export type LifecycleOutcome =
  | { readonly outcome: "applied"; readonly task: Task; readonly entry: ActivityDraft }
  | { readonly outcome: "ignored" };

type AgentRef = Pick<Agent, "id" | "officeId">;

function transition(
  task: Task,
  event: TaskLifecycleEvent,
  now: number,
  agent: AgentRef | null,
): Result<Task, OrganisationError> {
  switch (event.type) {
    case "started":
      return startTask(task, agent, event.attemptId, now);
    case "completed":
      return completeTask(task, event, now);
    case "failed":
      return failTask(task, event, now);
    case "rejected":
      return rejectTask(task, event, now);
    case "question":
      return askQuestion(task, event, now);
    case "paused":
      return pauseTask(task, event, now);
  }
}

/**
 * Applique un événement du bridge de façon idempotente : si la garde de la machine à états ne tient
 * pas (doublon d'un autre onglet, tâche remise à faire, autre agent, **autre tentative** : fin d'une
 * exécution ancienne rejouée), il est **ignoré** sans erreur.
 * Seule une consommation invalide refuse l'événement.
 *
 * `agent` (état courant de l'agent de l'événement) sert à `started` : si l'agent n'est plus
 * dans le bureau de la tâche, l'événement est **ignoré** (choix : comme les autres gardes, sans
 * erreur côté relais ; le bridge n'a pas à connaître l'organisation). Il sert aussi à rattacher une
 * tâche de groupe au membre qui la fait réellement tourner (`adoptRunningTask`, #415).
 */
export function applyTaskLifecycleEvent(
  task: Task,
  event: TaskLifecycleEvent,
  now: number,
  agent: AgentRef | null,
): Result<LifecycleOutcome, OrganisationError> {
  const next = transition(adoptRunningTask(task, agent), event, now, agent);
  if (!next.ok) {
    return next.error.code === "invalid_transition" ? ok({ outcome: "ignored" }) : next;
  }
  const detail =
    event.type === "failed" || event.type === "rejected"
      ? event.reason
      : next.value.pendingQuestion?.text;
  // L'agent de l'événement : une tâche de groupe rendue à son groupe n'en a déjà plus.
  const subject = { ...next.value, agentId: event.agentId };
  const entry = taskActivity(`task.${event.type}`, subject, now, detail);
  return ok({ outcome: "applied", task: next.value, entry });
}
