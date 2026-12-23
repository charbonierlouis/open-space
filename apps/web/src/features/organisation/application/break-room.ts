import { openBreakRoom, type BreakRoom } from "../domain/break-room";
import type { OrganisationError } from "../domain/errors";
import type { FloorSlot } from "../domain/floor-slot";
import { ok, type Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/** Requête : la salle de pause de l'entreprise, `null` si elle n'en a pas (#250). */
export class GetBreakRoom {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<BreakRoom | null, OrganisationError>> {
    return this.uow.run(async (tx) => ok(await tx.breakRooms.get()));
  }
}

/**
 * Cas d'usage : ajouter la salle de pause. Sous le même verrou que l'ouverture d'un bureau : aucune
 * contrainte SQL n'interdit à deux tables d'occuper la même cellule, c'est ce verrou qui le garantit.
 */
export class AddBreakRoom {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(slot: FloorSlot): Promise<Result<BreakRoom, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.offices.lockCreation();
      const existing = await tx.breakRooms.get();
      const offices = (await tx.offices.list()).map((office) => office.slot);
      const opened = openBreakRoom(existing, offices, slot, this.clock.now());
      if (opened.ok) await tx.breakRooms.save(opened.value);
      return opened;
    });
  }
}

/** Cas d'usage : supprimer la salle de pause ; sans effet s'il n'y en a pas (deux onglets). */
export class RemoveBreakRoom {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.offices.lockCreation();
      await tx.breakRooms.delete();
      return ok(undefined);
    });
  }
}
