import type { Id } from "@open-space/shared/domain";
import { invalid, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task, TaskStatus } from "../domain/task";
import type { OrganisationUnitOfWork } from "./ports";

export const DEFAULT_TASK_PAGE_SIZE = 100;
export const MAX_TASK_PAGE_SIZE = 200;

export interface ListTasksQuery {
  readonly officeId?: Id;
  readonly agentId?: Id;
  readonly status?: TaskStatus;
  readonly limit?: number;
  readonly offset?: number;
}

export interface TaskPage {
  readonly tasks: Task[];
  /** `offset` de la page suivante, `null` à la dernière page. */
  readonly nextOffset: number | null;
}

/** Requête : les tâches (ordre de création), filtrées par bureau, agent et/ou statut, paginées. */
export class ListTasks {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(query: ListTasksQuery = {}): Promise<Result<TaskPage, OrganisationError>> {
    const { limit = DEFAULT_TASK_PAGE_SIZE, offset = 0, ...filter } = query;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_TASK_PAGE_SIZE) {
      return Promise.resolve(
        invalid("limit", `La limite doit être un entier de 1 à ${MAX_TASK_PAGE_SIZE}.`),
      );
    }
    if (!Number.isInteger(offset) || offset < 0) {
      return Promise.resolve(invalid("offset", "Le décalage doit être un entier positif ou nul."));
    }
    return this.uow.run(async (tx) => {
      // Une tâche de plus que demandé : sa présence dit s'il existe une page suivante.
      const fetched = await tx.tasks.list({ ...filter, limit: limit + 1, offset });
      const tasks = fetched.slice(0, limit);
      return ok({ tasks, nextOffset: fetched.length > limit ? offset + limit : null });
    });
  }
}
