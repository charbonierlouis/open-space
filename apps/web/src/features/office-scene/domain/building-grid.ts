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

/** Rapport de taille du bureau du CEO (#89) : une fois et demie un bureau standard, dans les deux sens. */
export const CEO_ROOM_SCALE = 1.5;

/** Cellule à placer : son emplacement, et si c'est celle du bureau du CEO (rangée et colonne élargies). */
export interface CellSpec {
  readonly slot: CellSlot;
  readonly wide?: boolean;
}

/** Cellule posée : centre au sol (avant recentrage du bâtiment) et dimensions. */
export interface CellRect {
  center: { x: number; z: number };
  width: number;
  depth: number;
}

/**
 * Pose les cellules sur la grille. Toutes ont la taille de la plus grande pièce standard, sauf que la
 * colonne et la rangée d'un bureau du CEO (`wide`) sont élargies à `CEO_ROOM_SCALE` : la grille reste
 * jointive (aucun chevauchement) et les voisines du bureau du CEO partagent exactement son côté
 * commun. Sans cellule élargie, le résultat est celui de `cellCenter` (grille uniforme). La cellule
 * (0, 0) reste à l'origine ; le recentrage du bâtiment est fait par l'appelant.
 */
export function layoutCells(cells: readonly CellSpec[]): CellRect[] {
  if (cells.length === 0) return [];
  const wideColumns = new Set(cells.filter((c) => c.wide).map((c) => c.slot.x));
  const wideRows = new Set(cells.filter((c) => c.wide).map((c) => c.slot.y));
  const extraWidth = CELL_WIDTH * (CEO_ROOM_SCALE - 1);
  const extraDepth = CELL_DEPTH * (CEO_ROOM_SCALE - 1);
  const minX = Math.min(...cells.map((c) => c.slot.x));
  const minY = Math.min(...cells.map((c) => c.slot.y));
  /** Décalage du centre d'une colonne (rangée) par rapport à la grille uniforme. */
  const bias = (index: number, min: number, wide: Set<number>, extra: number) => {
    let total = wide.has(index) ? extra / 2 : 0;
    for (let k = min; k < index; k += 1) if (wide.has(k)) total += extra;
    return total;
  };
  const biasX = (x: number) => bias(x, minX, wideColumns, extraWidth);
  const biasZ = (y: number) => bias(y, minY, wideRows, extraDepth);
  return cells.map(({ slot }) => ({
    center: {
      x: slot.x * CELL_WIDTH + biasX(slot.x) - biasX(0) + 0,
      z: slot.y * CELL_DEPTH + biasZ(slot.y) - biasZ(0) + 0,
    },
    width: CELL_WIDTH + (wideColumns.has(slot.x) ? extraWidth : 0),
    depth: CELL_DEPTH + (wideRows.has(slot.y) ? extraDepth : 0),
  }));
}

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
 * Zones à laisser libres devant chaque porte, relatives au centre de la cellule (de la taille d'une
 * cellule standard par défaut, ou de `dimensions`) : les quatre côtés ont une porte potentielle (au
 * milieu), le mobilier ne doit jamais la boucher.
 */
export function doorZones(
  dimensions: { width: number; depth: number } = { width: CELL_WIDTH, depth: CELL_DEPTH },
): Record<Side, Footprint> {
  const halfDoor = DOOR_WIDTH / 2 + 0.3;
  const halfWidth = dimensions.width / 2;
  const halfDepth = dimensions.depth / 2;
  return {
    north: { minX: -halfDoor, maxX: halfDoor, minZ: -halfDepth, maxZ: -halfDepth + DOOR_CLEARANCE },
    south: { minX: -halfDoor, maxX: halfDoor, minZ: halfDepth - DOOR_CLEARANCE, maxZ: halfDepth },
    west: { minX: -halfWidth, maxX: -halfWidth + DOOR_CLEARANCE, minZ: -halfDoor, maxZ: halfDoor },
    east: { minX: halfWidth - DOOR_CLEARANCE, maxX: halfWidth, minZ: -halfDoor, maxZ: halfDoor },
  };
}
