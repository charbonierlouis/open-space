import type { Id, TaskStatus } from "@open-space/shared/domain";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : les tâches, filtrées par bureau, agent et/ou statut. */
export class ListTasks {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(filter?: {
    officeId?: Id;
    agentId?: Id;
    status?: TaskStatus;
  }): Promise<Result<Task[], OrganisationError>> {
    return this.uow.run(async (tx) => ok(await tx.tasks.list(filter)));
  }
}
