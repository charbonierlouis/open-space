import { occupiedSlots } from "../domain/break-room";
import type { OrganisationError } from "../domain/errors";
import { freeSlots, type FloorSlot } from "../domain/floor-slot";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : les emplacements où un nouveau bureau peut être ouvert (étage compact : distance à l'origine, puis y, puis x). */
export class ListFreeSlots {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<FloorSlot[], OrganisationError>> {
    return this.uow.run(async (tx) =>
      ok(freeSlots(occupiedSlots(await tx.offices.list(), await tx.breakRooms.get()))),
    );
  }
}
