import type { RateLimitRule } from "../../application/rate-limiter";

/**
 * Limites de départ (#123), par utilisateur et par classe de route (chaque classe a son compteur :
 * le polling régulier du navigateur n'épuise pas le budget des lectures, et inversement).
 * - `standard` : lectures et modifications courantes, 120 par minute ;
 * - `polling` : `dispatch`, `reconcile` et le relais des événements du bridge, appelés régulièrement
 *   (toutes les 30 s par onglet, plus à chaque événement) : plus large, mais pas infini ;
 * - `creation` : créations (bureau, agent, tâche, profil), 30 par minute : coûteuses et sans usage
 *   légitime en rafale ;
 * - `search` : recherche dans le registre des connecteurs (#195), 20 par minute : elle déclenche un
 *   appel sortant vers un service tiers.
 */
export const RATE_LIMITS = {
  standard: { limit: 120, windowMs: 60_000 },
  polling: { limit: 600, windowMs: 60_000 },
  creation: { limit: 30, windowMs: 60_000 },
  search: { limit: 20, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitClass = keyof typeof RATE_LIMITS;

export type RateLimits = Readonly<Record<RateLimitClass, RateLimitRule>>;
