import type { FloorSlot } from "../domain/floor-slot";

/** Pièce voisine potentielle : son emplacement et son nom. */
export interface NamedRoom {
  readonly slot: FloorSlot;
  readonly name: string;
}

export interface SlotChoice {
  readonly slot: FloorSlot;
  readonly label: string;
}

/**
 * Côtés d'un emplacement, dans l'ordre de la phrase. Vue isométrique (caméra du côté +X +Z) : `x` croît
 * vers la droite et le bas de l'écran, `y` vers la gauche et le bas. Une voisine à `y + 1` est donc
 * plus près de l'écran que l'emplacement, qui est derrière elle ; `y - 1` est « derrière », comme le
 * côté nord de la grille de la scène (`src/app/slot-convention.test.ts` relie les deux).
 */
const SIDES: readonly { dx: number; dy: number; phrase: string }[] = [
  { dx: 0, dy: 1, phrase: "derrière" },
  { dx: 1, dy: 0, phrase: "à gauche de" },
  { dx: -1, dy: 0, phrase: "à droite de" },
  { dx: 0, dy: -1, phrase: "devant" },
];

/**
 * Où se trouve un emplacement libre par rapport aux pièces voisines : « à droite de « Studio » »,
 * « derrière « Data » et à droite de « Studio » ». Sert de libellé au choix de l'emplacement au
 * clavier (équivalent du plan). Pur : l'UI n'a qu'à l'afficher.
 */
export function relativeSlotLabel(slot: FloorSlot, rooms: readonly NamedRoom[]): string {
  if (rooms.length === 0) return "premier emplacement de l'étage";
  const parts = SIDES.flatMap(({ dx, dy, phrase }) => {
    const neighbour = rooms.find(
      (room) => room.slot.x === slot.x + dx && room.slot.y === slot.y + dy,
    );
    return neighbour ? [`${phrase} « ${neighbour.name} »`] : [];
  });
  if (parts.length === 0) return "sans pièce voisine";
  if (parts.length === 1) return parts[0]!;
  return `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`;
}

/** Les emplacements libres avec leur libellé, dans l'ordre reçu. */
export function slotChoices(free: readonly FloorSlot[], rooms: readonly NamedRoom[]): SlotChoice[] {
  return free.map((slot) => ({ slot, label: relativeSlotLabel(slot, rooms) }));
}
