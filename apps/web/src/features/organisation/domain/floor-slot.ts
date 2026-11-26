import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/**
 * Emplacement d'un bureau : une cellule de l'étage (objet-valeur, coordonnées entières). L'étage est
 * une grille de cellules identiques ; une pièce occupe exactement une cellule, quelle que soit sa
 * taille (3 à 6 postes). Voisinage à 4 : deux cellules sont voisines si elles partagent un côté
 * (une porte relie deux pièces voisines).
 */
export interface FloorSlot {
  readonly x: number;
  readonly y: number;
}

/** Les coordonnées vont de -50 à 50 (étage de 101 × 101 cellules). */
export const MAX_SLOT_COORDINATE = 50;

/** Cellule du tout premier bureau. */
export const ORIGIN_SLOT: FloorSlot = { x: 0, y: 0 };

const inBounds = (value: number): boolean =>
  Number.isInteger(value) && Math.abs(value) <= MAX_SLOT_COORDINATE;

/** Crée un emplacement : entiers dans les bornes, sinon `invalid` (champ `slot`). `-0` devient `0`. */
export function floorSlot(x: number, y: number): Result<FloorSlot, OrganisationError> {
  if (!inBounds(x) || !inBounds(y)) {
    return invalid(
      "slot",
      `L'emplacement doit avoir des coordonnées entières de -${MAX_SLOT_COORDINATE} à ${MAX_SLOT_COORDINATE}.`,
    );
  }
  return ok({ x: x + 0, y: y + 0 });
}

export const isSameSlot = (a: FloorSlot, b: FloorSlot): boolean => a.x === b.x && a.y === b.y;

/** Les quatre cellules qui partagent un côté avec `slot` (bornes de l'étage non appliquées). */
export const adjacentSlots = ({ x, y }: FloorSlot): FloorSlot[] => [
  { x, y: y - 1 },
  { x: x - 1, y },
  { x: x + 1, y },
  { x, y: y + 1 },
];

export const areAdjacent = (a: FloorSlot, b: FloorSlot): boolean =>
  adjacentSlots(a).some((neighbour) => isSameSlot(neighbour, b));

const keyOf = ({ x, y }: FloorSlot): string => `${x},${y}`;
const distanceToOrigin = ({ x, y }: FloorSlot): number => Math.abs(x) + Math.abs(y);

/**
 * Emplacements libres : cellules voisines (côté commun) d'au moins un bureau existant, non
 * occupées et dans les bornes de l'étage. Étage vide : seulement l'origine (le tout premier bureau).
 *
 * **Ordre déterministe** (étage compact) : distance de Manhattan à l'origine croissante, puis `y`
 * croissant, puis `x` croissant ; indépendant de l'ordre des bureaux. Les créations sans demande
 * remplissent ainsi l'étage autour de l'origine au lieu de monter en colonne.
 */
export function freeSlots(occupied: readonly FloorSlot[]): FloorSlot[] {
  if (occupied.length === 0) return [ORIGIN_SLOT];
  const taken = new Set(occupied.map(keyOf));
  const free = new Map<string, FloorSlot>();
  for (const office of occupied) {
    for (const candidate of adjacentSlots(office)) {
      if (!inBounds(candidate.x) || !inBounds(candidate.y)) continue;
      if (taken.has(keyOf(candidate))) continue;
      free.set(keyOf(candidate), candidate);
    }
  }
  return [...free.values()].sort(
    (a, b) => distanceToOrigin(a) - distanceToOrigin(b) || a.y - b.y || a.x - b.x,
  );
}

/**
 * Emplacement libre le plus proche de `target` (distance de Manhattan), `target` exclu même s'il
 * semble libre (état périmé). Égalités départagées par l'ordre de `freeSlots`. `null` s'il n'y en a pas.
 */
export function nearestFreeSlot(
  occupied: readonly FloorSlot[],
  target: FloorSlot,
): FloorSlot | null {
  const distance = (slot: FloorSlot) => Math.abs(slot.x - target.x) + Math.abs(slot.y - target.y);
  let best: FloorSlot | null = null;
  for (const candidate of freeSlots(occupied)) {
    if (isSameSlot(candidate, target)) continue;
    if (best === null || distance(candidate) < distance(best)) best = candidate;
  }
  return best;
}

/**
 * Emplacement d'un nouveau bureau. Sans demande : le premier emplacement libre, ou `floor_full` si
 * l'étage n'en a plus. Avec demande : hors de l'étage `invalid`, déjà pris `slot_taken`, libre mais
 * ni à l'origine (étage vide) ni voisin d'une pièce existante `slot_not_adjacent`.
 */
export function chooseSlot(
  occupied: readonly FloorSlot[],
  requested?: FloorSlot,
): Result<FloorSlot, OrganisationError> {
  const free = freeSlots(occupied);
  if (requested === undefined) {
    const first = free[0];
    return first
      ? ok(first)
      : conflict("floor_full", "L'étage est plein : plus aucun emplacement libre pour un bureau.");
  }
  const slot = floorSlot(requested.x, requested.y);
  if (!slot.ok) return slot;
  if (occupied.some((other) => isSameSlot(other, slot.value))) {
    return conflict("slot_taken", "Cet emplacement est déjà occupé par un autre bureau.");
  }
  if (!free.some((candidate) => isSameSlot(candidate, slot.value))) {
    return occupied.length === 0
      ? conflict("slot_not_adjacent", "Le premier bureau se place à l'origine (0, 0).")
      : conflict(
          "slot_not_adjacent",
          "Le nouveau bureau doit partager un côté avec un bureau existant.",
        );
  }
  return ok(slot.value);
}
