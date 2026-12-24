import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task, TaskDraft } from "../domain/task";
import { AssignTask } from "./assign-task";
import { runAtomically } from "./atomic";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { UpdateTask } from "./update-task";

export interface TaskRevision {
  /** Titre / description à modifier (vide : aucun). */
  readonly changes: Partial<TaskDraft>;
  /** Absent : l'affectation ne change pas ; `null` : désaffecter. */
  readonly agentId?: Id | null;
  /** Groupe (#415) à qui confier la tâche, à la place d'un agent ; absent : inchangé. */
  readonly groupId?: Id;
}

/**
 * Cas d'usage : modifier titre et description d'une tâche ET l'affecter (ou la désaffecter), dans
 * une seule transaction (le `PATCH /api/tasks/:id` qui mélange les deux est atomique). Verrous
 * dans l'ordre bureau, agent puis tâche, pris d'emblée pour respecter l'ordre de `AssignTask`.
 */
export class ReviseTask {
  private readonly update: UpdateTask;
  private readonly assign: AssignTask;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    ids: IdGenerator,
    clock: Clock,
  ) {
    this.update = new UpdateTask(uow, ids, clock);
    this.assign = new AssignTask(uow, ids, clock);
  }

  execute(taskId: Id, revision: TaskRevision): Promise<Result<Task, OrganisationError>> {
    return runAtomically(this.uow, async (tx) => {
      if (revision.groupId !== undefined) await tx.tasks.lockDispatch();
      const known = await tx.tasks.get(taskId);
      if (!known) return notFound("Tâche introuvable.");
      if (revision.groupId !== undefined) await tx.offices.getForUpdate(known.officeId);
      if (revision.agentId) {
        await tx.offices.getForUpdate(known.officeId);
        await tx.agents.getForUpdate(revision.agentId);
      }
      let current: Result<Task, OrganisationError> = ok(known);
      if (Object.keys(revision.changes).length > 0) {
        current = await this.update.executeIn(tx, taskId, revision.changes);
        if (!current.ok) return current;
      }
      if (revision.groupId !== undefined) {
        return this.assign.toGroupIn(tx, taskId, revision.groupId);
      }
      if (revision.agentId !== undefined) {
        return this.assign.executeIn(tx, taskId, revision.agentId);
      }
      return current;
    });
  }
}
