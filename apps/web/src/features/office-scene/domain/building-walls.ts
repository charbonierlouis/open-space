import { neighbourSlot, type CellSlot } from "./building-grid";

/** Les deux côtés « du fond » : ceux qui font face au fond de l'écran dans la vue isométrique. */
export type BackSide = "north" | "west";

export interface BackWall {
  slot: CellSlot;
  side: BackSide;
}

/**
 * Cloison basse entre deux pièces voisines, avec une porte centrée. `from` est la pièce de gauche
 * (`east` : `to` est à +X) ou de derrière (`south` : `to` est à +Z) : chaque côté commun n'a donc
 * qu'une seule cloison.
 */
export interface Partition {
  from: CellSlot;
  to: CellSlot;
  direction: "east" | "south";
}

export interface BuildingWalls {
  backWalls: BackWall[];
  partitions: Partition[];
}

const keyOf = ({ x, y }: CellSlot) => `${x},${y}`;

/**
 * Murs du bâtiment (fonction pure). Règles :
 * - un mur n'existe que sur les deux côtés du fond d'une pièce (nord et ouest : ils font face au
 *   fond de l'écran, la caméra voit leur face intérieure) ET seulement sans pièce voisine de ce côté ;
 * - un côté commun à deux pièces (voisinage à 4) devient une cloison basse avec une porte centrée ;
 * - les côtés avant (sud, est) sans voisine n'ont rien : on voit dans la pièce.
 * Pièces en diagonale ou îlots : aucune cloison, chacune garde ses murs. Les doublons sont ignorés.
 */
export function computeBuildingWalls(slots: readonly CellSlot[]): BuildingWalls {
  const unique = [...new Map(slots.map((slot) => [keyOf(slot), slot])).values()];
  const present = new Set(unique.map(keyOf));
  const has = (slot: CellSlot) => present.has(keyOf(slot));

  const backWalls: BackWall[] = [];
  const partitions: Partition[] = [];
  for (const slot of unique) {
    if (!has(neighbourSlot(slot, "north"))) backWalls.push({ slot, side: "north" });
    if (!has(neighbourSlot(slot, "west"))) backWalls.push({ slot, side: "west" });
    const east = neighbourSlot(slot, "east");
    if (has(east)) partitions.push({ from: slot, to: east, direction: "east" });
    const south = neighbourSlot(slot, "south");
    if (has(south)) partitions.push({ from: slot, to: south, direction: "south" });
  }
  return { backWalls, partitions };
}
