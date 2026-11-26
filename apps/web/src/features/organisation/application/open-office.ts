import { officeActivity } from "../domain/activity";
import type { OrganisationError } from "../domain/errors";
import { openOffice, type Office, type OfficeDraft } from "../domain/office";
import { conflict } from "../domain/errors";
import type { Result } from "../domain/result";
import {
  SlotTakenError,
  type Clock,
  type IdGenerator,
  type OrganisationTransaction,
  type OrganisationUnitOfWork,
} from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : ouvrir un bureau. L'emplacement est choisi (ou vérifié) **sous le verrou de création
 * de bureau**, dans la même unité de travail que l'insertion : deux créations simultanées voient
 * chacune les emplacements de l'autre une fois son tour venu. La contrainte d'unicité en base reste
 * le filet (`SlotTakenError` traduite en `slot_taken`).
 */
export class OpenOffice {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: OfficeDraft): Promise<Result<Office, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, input));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé, ex. le seed). */
  async executeIn(
    tx: OrganisationTransaction,
    input: OfficeDraft,
  ): Promise<Result<Office, OrganisationError>> {
    const now = this.clock.now();
    // Idempotent dans une même transaction : le seed a déjà pris le verrou.
    await tx.offices.lockCreation();
    const occupied = (await tx.offices.list()).map((office) => office.slot);
    const opened = openOffice({ id: this.ids.newId(), now }, input, occupied);
    if (!opened.ok) return opened;
    try {
      await tx.offices.save(opened.value);
    } catch (error) {
      if (error instanceof SlotTakenError) return conflict("slot_taken", error.message);
      throw error;
    }
    await recordActivity(tx, this.ids, officeActivity("office.opened", opened.value, now));
    return opened;
  }
}
