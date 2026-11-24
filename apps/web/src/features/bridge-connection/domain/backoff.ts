export const RECONNECT_BASE_DELAY_MS = 1_000;
export const RECONNECT_MAX_DELAY_MS = 30_000;

/**
 * Délai de reconnexion : backoff exponentiel plafonné, avec jitter (50 % à 100 % du délai).
 * `random` renvoie un nombre dans [0, 1[ (l'aléa est un paramètre : la fonction reste pure).
 */
export function computeBackoff(
  attempt: number,
  random: () => number,
  baseMs = RECONNECT_BASE_DELAY_MS,
  maxMs = RECONNECT_MAX_DELAY_MS,
): number {
  const raw = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(raw * (0.5 + random() * 0.5));
}
