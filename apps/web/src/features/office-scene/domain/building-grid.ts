import { computeOfficeLayout, MAX_WORKSTATIONS } from "./office-layout";

/** Emprise rectangulaire (plan XZ). */
export interface Footprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Cellule de la grille de parcelles (équivalent, côté scène, de l'emplacement d'Organisation : le
 * contexte est étanche, la composition dans `src/app` passe les entiers tels quels).
 */
export interface CellSlot {
  readonly x: number;
  readonly y: number;
}

/**
 * Taille de la cellule : celle de la plus grande pièce (6 postes). Toutes les pièces la remplissent,
 * quel que soit leur nombre de postes : le bâtiment est net et deux voisines sont collées.
 *
 * **Correspondance slot → monde** (vue isométrique, caméra du côté +X +Z) : `x` croît vers +X (vers la
 * droite de l'écran, en descendant), `y` croît vers +Z (vers la gauche de l'écran, en descendant),
 * donc `y - 1` est « derrière » (vers le fond de l'écran, -Z) et `x - 1` à gauche (-X). Le centre
 * de la cellule (0, 0) est l'origine ; la scène recentre ensuite le bâtiment entier (translation).
 */
export const CELL_WIDTH = computeOfficeLayout({ seats: MAX_WORKSTATIONS }).room.width;
export const CELL_DEPTH = computeOfficeLayout({ seats: MAX_WORKSTATIONS }).room.depth;
export const WALL_HEIGHT = computeOfficeLayout({ seats: MAX_WORKSTATIONS }).room.wallHeight;

/** Largeur de l'ouverture d'une porte, centrée sur le côté commun de deux pièces. */
export const DOOR_WIDTH = 2.4;
/** Profondeur (dans chaque pièce) laissée libre devant une porte. */
const DOOR_CLEARANCE = 1.8;

export type Side = "north" | "south" | "west" | "east";

/** Centre de la cellule, au sol (avant recentrage du bâtiment). `+ 0` évite `-0`. */
export function cellCenter(slot: CellSlot): { x: number; z: number } {
  return { x: slot.x * CELL_WIDTH + 0, z: slot.y * CELL_DEPTH + 0 };
}

export function cellFootprint(slot: CellSlot): Footprint {
  const { x, z } = cellCenter(slot);
  return {
    minX: x - CELL_WIDTH / 2,
    maxX: x + CELL_WIDTH / 2,
    minZ: z - CELL_DEPTH / 2,
    maxZ: z + CELL_DEPTH / 2,
  };
}

/** Cellule voisine par un côté : nord = derrière (-Z), sud = devant (+Z), ouest = -X, est = +X. */
export function neighbourSlot(slot: CellSlot, side: Side): CellSlot {
  switch (side) {
    case "north":
      return { x: slot.x, y: slot.y - 1 };
    case "south":
      return { x: slot.x, y: slot.y + 1 };
    case "west":
      return { x: slot.x - 1, y: slot.y };
    case "east":
      return { x: slot.x + 1, y: slot.y };
  }
}

/** Union des emprises des cellules ; `null` sans cellule. */
export function slotsFootprint(slots: readonly CellSlot[]): Footprint | null {
  if (slots.length === 0) return null;
  const footprints = slots.map(cellFootprint);
  return {
    minX: Math.min(...footprints.map((f) => f.minX)),
    maxX: Math.max(...footprints.map((f) => f.maxX)),
    minZ: Math.min(...footprints.map((f) => f.minZ)),
    maxZ: Math.max(...footprints.map((f) => f.maxZ)),
  };
}

/**
 * Zones à laisser libres devant chaque porte, relatives au centre de la cellule : les quatre côtés
 * ont une porte potentielle (au milieu), le mobilier ne doit jamais la boucher.
 */
export function doorZones(): Record<Side, Footprint> {
  const halfDoor = DOOR_WIDTH / 2 + 0.3;
  const halfWidth = CELL_WIDTH / 2;
  const halfDepth = CELL_DEPTH / 2;
  return {
    north: { minX: -halfDoor, maxX: halfDoor, minZ: -halfDepth, maxZ: -halfDepth + DOOR_CLEARANCE },
    south: { minX: -halfDoor, maxX: halfDoor, minZ: halfDepth - DOOR_CLEARANCE, maxZ: halfDepth },
    west: { minX: -halfWidth, maxX: -halfWidth + DOOR_CLEARANCE, minZ: -halfDoor, maxZ: halfDoor },
    east: { minX: halfWidth - DOOR_CLEARANCE, maxX: halfWidth, minZ: -halfDoor, maxZ: halfDoor },
  };
}
