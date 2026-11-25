import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { updateTask, type Task, type TaskDraft } from "../domain/task";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : modifier titre et description d'une tâche à faire. */
export class UpdateTask {
  // `ids` n'est pas utilisé (pas de journal) : la signature reste celle des cas d'usage d'écriture.
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    _ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(taskId: Id, changes: Partial<TaskDraft>): Promise<Result<Task, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, taskId, changes));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé). */
  async executeIn(
    tx: OrganisationTransaction,
    taskId: Id,
    changes: Partial<TaskDraft>,
  ): Promise<Result<Task, OrganisationError>> {
    const task = await tx.tasks.getForUpdate(taskId);
    if (!task) return notFound("Tâche introuvable.");
    const updated = updateTask(task, changes, this.clock.now());
    if (!updated.ok) return updated;
    await tx.tasks.save(updated.value);
    return ok(updated.value);
  }
}
