import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import type { Office } from "../domain/office";
import { removeOfficeGuideline } from "../domain/office-guideline";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : supprimer une consigne de bureau (#445), sous le verrou du bureau. */
export class RemoveOfficeGuideline {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, guidelineId: Id): Promise<Result<Office, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const updated = removeOfficeGuideline(office, guidelineId, this.clock.now());
      if (!updated.ok) return updated;
      await tx.offices.save(updated.value);
      return ok(updated.value);
    });
  }
}
