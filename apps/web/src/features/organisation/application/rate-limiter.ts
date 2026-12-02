/** Règle de limitation : au plus `limit` requêtes par fenêtre de `windowMs` millisecondes. */
export interface RateLimitRule {
  readonly limit: number;
  readonly windowMs: number;
}

export type RateLimitDecision =
  | { readonly allowed: true; readonly remaining: number }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

/**
 * Port de limitation du nombre de requêtes (#123). Le compteur doit être partagé entre toutes les
 * instances serverless (Postgres en production) : jamais une mémoire de processus. `hit` compte la
 * requête en cours pour `key` et dit si elle passe.
 */
export interface RateLimiter {
  hit(key: string, rule: RateLimitRule): Promise<RateLimitDecision>;
}

/** Fenêtre fixe contenant `now` : alignée sur des multiples de `windowMs` (bornes en ms epoch). */
export function fixedWindow(now: number, windowMs: number): { start: number; end: number } {
  const start = Math.floor(now / windowMs) * windowMs;
  return { start, end: start + windowMs };
}

/** Décision pour la `count`-ième requête de la fenêtre courante (partagée par tous les adapters). */
export function decideRateLimit(
  count: number,
  rule: RateLimitRule,
  now: number,
): RateLimitDecision {
  if (count <= rule.limit) return { allowed: true, remaining: rule.limit - count };
  const { end } = fixedWindow(now, rule.windowMs);
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((end - now) / 1000)) };
}

/** Nombre maximal de fenêtres expirées supprimées par nettoyage (borne le coût d'une requête). */
export const RATE_LIMIT_CLEANUP_BATCH = 50;
