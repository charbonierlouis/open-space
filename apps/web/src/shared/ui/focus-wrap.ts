/**
 * Piège à focus d'une fenêtre : indice de l'élément à focaliser de force, ou `null` quand le
 * navigateur peut avancer seul. `current` vaut -1 si le focus n'est sur aucun élément de la liste.
 */
export function wrapFocusIndex(input: {
  count: number;
  current: number;
  backwards: boolean;
}): number | null {
  const { count, current, backwards } = input;
  if (count === 0) return null;
  if (current < 0) return backwards ? count - 1 : 0;
  if (!backwards && current === count - 1) return 0;
  if (backwards && current === 0) return count - 1;
  return null;
}
