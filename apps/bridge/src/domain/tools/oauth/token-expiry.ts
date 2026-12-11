/** Un jeton d'accès est renouvelé quand il expire dans moins d'une minute. */
export const TOKEN_REFRESH_MARGIN_MS = 60_000;

/**
 * Le jeton d'accès doit-il être renouvelé avant une session ? Échéance inconnue : non (il ne l'est
 * que s'il est refusé par le service).
 */
export function needsRefresh(
  now: number,
  expiresAt: number | undefined,
  marginMs: number = TOKEN_REFRESH_MARGIN_MS,
): boolean {
  return expiresAt !== undefined && now >= expiresAt - marginMs;
}

/** L'échéance connue est atteinte. */
export function hasExpired(now: number, expiresAt: number | undefined): boolean {
  return expiresAt !== undefined && now >= expiresAt;
}
