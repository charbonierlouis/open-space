import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureTaskDeletable } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : supprimer une tâche (tout statut sauf `in_progress`, hors réservation active et hors
 * exécution qui tourne ailleurs).
 */
export class DeleteTask {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(taskId: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const deletable = ensureTaskDeletable(task, this.clock.now());
      if (!deletable.ok) return deletable;
      await tx.tasks.delete(taskId);
      await recordActivity(tx, this.ids, taskActivity("task.deleted", task, this.clock.now()));
      return ok(undefined);
    });
  }
}
