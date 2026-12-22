import { conflict, type OrganisationError } from "./errors";
import { chooseSlot, type FloorSlot } from "./floor-slot";
import { ok, type Result } from "./result";

/**
 * Salle de pause partagée (#250) : facultative, une seule par entreprise, sur une cellule de l'étage.
 * Ce n'est pas un bureau (ni poste, ni projet, ni outils) : elle a sa propre table, et rien de ce qui
 * concerne les bureaux (embauche, répartition, accès) n'a à l'exclure.
 */
export interface BreakRoom {
  readonly slot: FloorSlot;
  readonly createdAt: number;
}

/** Ajoute la salle à l'emplacement demandé, aux mêmes conditions qu'un bureau (libre et voisin). */
export function openBreakRoom(
  existing: BreakRoom | null,
  officeSlots: readonly FloorSlot[],
  requested: FloorSlot,
  now: number,
): Result<BreakRoom, OrganisationError> {
  if (existing) {
    return conflict("break_room_exists", "Votre entreprise a déjà une salle de pause.");
  }
  const slot = chooseSlot(officeSlots, requested);
  return slot.ok ? ok({ slot: slot.value, createdAt: now }) : slot;
}

/** Cellules occupées de l'étage : les bureaux, puis la salle de pause. */
export const occupiedSlots = (
  offices: readonly { readonly slot: FloorSlot }[],
  breakRoom: BreakRoom | null,
): FloorSlot[] => [...offices, ...(breakRoom ? [breakRoom] : [])].map(({ slot }) => slot);
