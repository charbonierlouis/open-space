/** Raffinement de l'approche : part de l'écart résorbée par seconde (en exponentielle). */
const RATE = 9;
/** En deçà de cet écart, la valeur se cale sur l'objectif (sinon l'approche ne finit jamais). */
const SNAP_EPSILON = 1e-3;

/**
 * Rapproche `current` de `goal` en `dtSeconds` (lissage exponentiel, indépendant de la cadence
 * d'images) ; se cale exactement sur l'objectif quand l'écart devient négligeable. Pure : la
 * transition de la caméra la rappelle à chaque image tant qu'elle n'a pas atteint son objectif.
 */
export function approach(current: number, goal: number, dtSeconds: number): number {
  const gap = goal - current;
  if (Math.abs(gap) < SNAP_EPSILON) return goal;
  return current + gap * (1 - Math.exp(-RATE * dtSeconds));
}
