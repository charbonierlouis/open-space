import type { Id } from "@open-space/shared/domain";
import { err, ok, type Result } from "../domain/result";
import { validateFeedback, validateTaskDraft, type TaskDraft, type TaskView } from "../domain/task";
import { validateAnswer } from "../domain/task-question";
import type { PendingQuestionItem } from "./list-pending-questions";
import type {
  OrganisationApi,
  OrganisationApiFailure,
  QuestionAnswerRequest,
  TaskCreationRequest,
  TaskStatusChange,
} from "./organisation-api";

/**
 * Échec d'une action sur une tâche : saisie refusée avant l'appel (mêmes règles que le domaine),
 * refus de l'API (code et message affichables tels quels), panne, ou données pas encore prêtes.
 */
export type TaskChangeFailure =
  | { readonly kind: "invalid"; readonly field: string; readonly message: string }
  | OrganisationApiFailure
  | { readonly kind: "not_ready" };

/**
 * Cas d'usage (navigateur) : créer, modifier, confier, retirer l'agent, valider ou redemander,
 * supprimer une tâche. Le domaine reste l'autorité côté serveur ; ici on ne fait que vérifier la
 * saisie avec ses règles et transmettre tel quel le refus de l'API (transition interdite…).
 */
export class TaskCommandsFromBrowser {
  constructor(private readonly api: OrganisationApi) {}

  async create(request: TaskCreationRequest): Promise<Result<TaskView, TaskChangeFailure>> {
    const checked = validateTaskDraft<TaskDraft>(request);
    if (!checked.ok) return err(invalid(checked.error));
    return this.api.createTask({ ...request, ...checked.value });
  }

  async update(
    taskId: Id,
    changes: Partial<TaskDraft>,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    const checked = validateTaskDraft(changes);
    if (!checked.ok) return err(invalid(checked.error));
    return this.api.updateTask(taskId, checked.value);
  }

  assign(taskId: Id, agentId: Id): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.api.assignTask(taskId, agentId);
  }

  /** Confie la tâche à un groupe de son bureau (#416). */
  assignToGroup(taskId: Id, groupId: Id): Promise<Result<TaskView, TaskChangeFailure>> {
    return this.api.assignTaskToGroup(taskId, groupId);
  }

  /**
   * Retire l'agent. Idempotent : si le serveur répond `invalid_transition` (la tâche est déjà dans le
   * Backlog, un autre onglet l'a retirée) et que la tâche relue y est bien, l'action a réussi.
   */
  async unassign(taskId: Id): Promise<Result<TaskView, TaskChangeFailure>> {
    const result = await this.api.unassignTask(taskId);
    if (
      result.ok ||
      result.error.kind !== "rejected" ||
      result.error.code !== "invalid_transition"
    ) {
      return result;
    }
    const tasks = await this.api.listTasks();
    const current = tasks.ok ? tasks.value.tasks.find((task) => task.id === taskId) : undefined;
    return current?.status === "backlog" ? ok(current) : result;
  }

  async changeStatus(
    taskId: Id,
    change: TaskStatusChange,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    if (change.action !== "rework") return this.api.changeTaskStatus(taskId, change);
    const feedback = validateFeedback(change.feedback);
    if (!feedback.ok) return err(invalid(feedback.error));
    return this.api.changeTaskStatus(taskId, {
      action: "rework",
      ...(feedback.value === null ? {} : { feedback: feedback.value }),
    });
  }

  /** Répond à la question d'un agent (#260) : une réponse vide ou trop longue ne part pas. */
  async answer(
    taskId: Id,
    { attemptId, answer }: QuestionAnswerRequest,
  ): Promise<Result<TaskView, TaskChangeFailure>> {
    const checked = validateAnswer(answer);
    if (!checked.ok) return err(invalid(checked.error));
    return this.api.answerQuestion(taskId, { attemptId, answer: checked.value });
  }

  /** Questions en attente de l'entreprise (#262). */
  pendingQuestions(): Promise<Result<readonly PendingQuestionItem[], OrganisationApiFailure>> {
    return this.api.listPendingQuestions();
  }

  remove(taskId: Id): Promise<Result<void, TaskChangeFailure>> {
    return this.api.deleteTask(taskId);
  }
}

function invalid(
  error: { readonly message: string } & Partial<{ field: string }>,
): TaskChangeFailure {
  return { kind: "invalid", field: error.field ?? "", message: error.message };
}
