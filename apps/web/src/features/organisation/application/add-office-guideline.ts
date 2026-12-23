import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import type { Office } from "../domain/office";
import { addOfficeGuideline } from "../domain/office-guideline";
import { ok, type Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : ajouter une consigne à un bureau (#445), sous le verrou du bureau (des ajouts
 * simultanés ne dépassent pas la limite). Aucune condition sur les tâches en cours : elles gardent
 * ce qu'elles ont reçu, le lancement suivant lit la nouvelle liste.
 */
export class AddOfficeGuideline {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, text: string): Promise<Result<Office, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const updated = addOfficeGuideline(office, { id: this.ids.newId(), text }, this.clock.now());
      if (!updated.ok) return updated;
      await tx.offices.save(updated.value);
      return ok(updated.value);
    });
  }
}
