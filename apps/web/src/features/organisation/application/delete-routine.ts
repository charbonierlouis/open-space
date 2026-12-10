import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";
import { removeRoutines } from "./remove-routines";

/** Cas d'usage : supprimer une routine. Ses tâches restent, détachées ; son historique de sauts disparaît. */
export class DeleteRoutine {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(id: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      // Même ordre de verrous que la matérialisation : répartition, puis routine, puis tâches.
      await tx.tasks.lockDispatch();
      if ((await removeRoutines(tx, [id])) === 0) return notFound("Routine introuvable.");
      return ok(undefined);
    });
  }
}
