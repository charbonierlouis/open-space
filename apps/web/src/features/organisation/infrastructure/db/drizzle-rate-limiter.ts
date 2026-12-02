import { lt, sql } from "drizzle-orm";
import {
  RATE_LIMIT_CLEANUP_BATCH,
  decideRateLimit,
  fixedWindow,
  type RateLimitDecision,
  type RateLimitRule,
  type RateLimiter,
} from "../../application/rate-limiter";
import type { Clock } from "../../application/ports";
import type { Database } from "./database";
import { rateLimitWindows } from "./schema";

/**
 * Limiteur Postgres à fenêtre fixe, partagé entre toutes les instances serverless. Un seul aller-retour
 * par requête : `INSERT … ON CONFLICT DO UPDATE … WHERE count < limit RETURNING` (atomique, donc exact
 * sous concurrence ; une ligne renvoyée = la requête passe, aucune = refus, et un refus n'écrit plus).
 * La création d'une fenêtre (une fois par clé et par fenêtre) déclenche un nettoyage borné des
 * fenêtres expirées, verrouillées en `SKIP LOCKED` : deux nettoyages concurrents ne s'attendent pas.
 */
export class DrizzleRateLimiter implements RateLimiter {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  async hit(key: string, rule: RateLimitRule): Promise<RateLimitDecision> {
    const now = this.clock.now();
    const { start, end } = fixedWindow(now, rule.windowMs);
    const written = await this.db
      .insert(rateLimitWindows)
      .values({ key, windowStart: start, expiresAt: end, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimitWindows.key, rateLimitWindows.windowStart],
        set: { count: sql`${rateLimitWindows.count} + 1` },
        setWhere: lt(rateLimitWindows.count, rule.limit),
      })
      .returning({ count: rateLimitWindows.count });
    const row = written[0];
    if (!row) return decideRateLimit(rule.limit + 1, rule, now);
    if (row.count === 1) await this.cleanup(now);
    return decideRateLimit(row.count, rule, now);
  }

  private async cleanup(now: number): Promise<void> {
    await this.db.delete(rateLimitWindows).where(
      sql`(${rateLimitWindows.key}, ${rateLimitWindows.windowStart}) IN (
        SELECT ${rateLimitWindows.key}, ${rateLimitWindows.windowStart} FROM ${rateLimitWindows}
        WHERE ${rateLimitWindows.expiresAt} <= ${now}
        ORDER BY ${rateLimitWindows.expiresAt}
        LIMIT ${RATE_LIMIT_CLEANUP_BATCH}
        FOR UPDATE SKIP LOCKED
      )`,
    );
  }
}
