import { isSameSlot, type FloorSlot } from "../domain/floor-slot";

/**
 * Emplacement réellement sélectionné : le choix s'il est toujours libre, sinon le premier
 * emplacement libre (le plan est rafraîchi, un autre onglet a pu prendre la cellule), sinon `null`.
 */
export function resolveSlot(
  chosen: FloorSlot | null,
  free: readonly FloorSlot[],
): FloorSlot | null {
  if (chosen && free.some((slot) => isSameSlot(slot, chosen))) return chosen;
  return free[0] ?? null;
}
