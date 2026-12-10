import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : supprimer une routine. Ses tâches restent, détachées ; son historique de sauts disparaît. */
export class DeleteRoutine {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(id: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (!(await tx.routines.getForUpdate(id))) return notFound("Routine introuvable.");
      await tx.routines.delete(id);
      return ok(undefined);
    });
  }
}
