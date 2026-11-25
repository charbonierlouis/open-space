import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : une tâche par identifiant. */
export class GetTask {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(taskId: Id): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const task = await tx.tasks.get(taskId);
      return task ? ok(task) : notFound("Tâche introuvable.");
    });
  }
}
