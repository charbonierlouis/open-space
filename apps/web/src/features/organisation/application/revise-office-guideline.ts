import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import type { Office } from "../domain/office";
import { reviseOfficeGuideline } from "../domain/office-guideline";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : modifier le texte d'une consigne de bureau (#445), sous le verrou du bureau. */
export class ReviseOfficeGuideline {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, guidelineId: Id, text: string): Promise<Result<Office, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const updated = reviseOfficeGuideline(office, guidelineId, text, this.clock.now());
      if (!updated.ok) return updated;
      await tx.offices.save(updated.value);
      return ok(updated.value);
    });
  }
}
