import type { Id } from "@open-space/shared/domain";
import type { TaskCreationRequest, TaskStatusChange } from "../application/organisation-api";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { Result } from "../domain/result";
import type { TaskDraft, TaskView } from "../domain/task";

type Outcome<T = TaskView> = Promise<Result<T, TaskChangeFailure>>;

/** Les actions que le tableau des tâches peut demander (celles de la session de l'Organisation). */
export interface BoardActions {
  createTask: (request: TaskCreationRequest) => Outcome;
  updateTask: (taskId: Id, changes: Partial<TaskDraft>) => Outcome;
  assignTask: (taskId: Id, agentId: Id) => Outcome;
  unassignTask: (taskId: Id) => Outcome;
  changeTaskStatus: (taskId: Id, change: TaskStatusChange) => Outcome;
  deleteTask: (taskId: Id) => Outcome<void>;
}
