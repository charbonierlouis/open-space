import type { Id } from "@open-space/shared/domain";
import { officeActivity } from "../domain/activity";
import { ensureOfficeNotCeo } from "../domain/ceo";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { ensureOfficeCanClose } from "../domain/staffing";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : fermer un bureau vide (sans agent ni tâche). Prend le verrou de création (comme
 * `OpenOffice`, même ordre : création, puis ligne du bureau) : sans lui, une fermeture concurrente
 * pourrait supprimer le voisin d'un bureau en cours d'ouverture entre la lecture des emplacements et
 * l'insertion.
 */
export class CloseOffice {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.offices.lockCreation();
      const office = await tx.offices.getForUpdate(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const editable = ensureOfficeNotCeo(office);
      if (!editable.ok) return editable;
      const closable = ensureOfficeCanClose({
        agents: await tx.agents.countByOffice(officeId),
        tasks: await tx.tasks.countByOffice(officeId),
      });
      if (!closable.ok) return closable;
      await tx.offices.delete(officeId);
      await recordActivity(tx, this.ids, officeActivity("office.closed", office, this.clock.now()));
      return ok(undefined);
    });
  }
}
