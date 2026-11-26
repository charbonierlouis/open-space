import { isSameSlot, nearestFreeSlot, type FloorSlot } from "../domain/floor-slot";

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

/**
 * Emplacement sélectionné : l'emplacement libre le plus proche d'un refus (`nearest`) s'il y en a un,
 * sinon le choix, le tout ramené à un emplacement libre (`resolveSlot`).
 */
export function selectedSlot({
  chosen,
  nearest,
  free,
}: {
  chosen: FloorSlot | null;
  nearest: FloorSlot | null;
  free: readonly FloorSlot[];
}): FloorSlot | null {
  return resolveSlot(nearest ?? chosen, free);
}

/** Message affiché quand l'emplacement choisi sur la scène a été pris avant l'ouverture. */
export const PRESELECTION_TAKEN_NOTICE =
  "L'emplacement choisi sur la scène n'est plus libre : l'emplacement libre le plus proche est sélectionné.";

/**
 * Présélection jugée plus tard : les bureaux n'étaient pas prêts à l'ouverture (`ready` faux alors), ils le
 * sont maintenant. `null` : rien à faire (pas encore prêt, ou déjà jugée, `resolved`) ; sinon le résultat de
 * `preselectedSlot`, à appliquer une seule fois.
 */
export function latePreselection({
  resolved,
  ...rest
}: {
  initial: FloorSlot | null;
  occupied: readonly FloorSlot[];
  free: readonly FloorSlot[];
  ready: boolean;
  resolved: boolean;
}): { slot: FloorSlot | null; notice: string | null } | null {
  if (resolved || !rest.ready) return null;
  return preselectedSlot(rest);
}

/**
 * Emplacement présélectionné à l'ouverture de « Construire une pièce » (lu une seule fois). S'il n'est
 * plus libre, l'emplacement libre le plus proche le remplace, avec un message. Tant que les bureaux
 * ne sont pas chargés (`ready` faux), rien n'est jugé.
 */
export function preselectedSlot({
  initial,
  occupied,
  free,
  ready,
}: {
  initial: FloorSlot | null;
  occupied: readonly FloorSlot[];
  free: readonly FloorSlot[];
  ready: boolean;
}): { slot: FloorSlot | null; notice: string | null } {
  if (initial === null || !ready || free.some((slot) => isSameSlot(slot, initial))) {
    return { slot: initial, notice: null };
  }
  return { slot: nearestFreeSlot(occupied, initial), notice: PRESELECTION_TAKEN_NOTICE };
}
