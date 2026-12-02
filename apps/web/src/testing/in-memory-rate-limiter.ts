import {
  RATE_LIMIT_CLEANUP_BATCH,
  decideRateLimit,
  fixedWindow,
  type RateLimitDecision,
  type RateLimitRule,
  type RateLimiter,
} from "@/features/organisation/application/rate-limiter";
import type { Clock } from "@/features/organisation/application/ports";

interface Window {
  readonly key: string;
  readonly start: number;
  readonly end: number;
  count: number;
}

/** Faux en mémoire du limiteur : même comportement que l'adapter Postgres (fenêtre fixe, nettoyage borné). */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(private readonly clock: Clock) {}

  async hit(key: string, rule: RateLimitRule): Promise<RateLimitDecision> {
    const now = this.clock.now();
    const { start, end } = fixedWindow(now, rule.windowMs);
    const id = `${key}@${start}`;
    const existing = this.windows.get(id);
    if (existing) {
      // Comme `UPDATE … WHERE count < limit` : un refus n'incrémente plus.
      if (existing.count >= rule.limit) return decideRateLimit(rule.limit + 1, rule, now);
      existing.count += 1;
      return decideRateLimit(existing.count, rule, now);
    }
    this.windows.set(id, { key, start, end, count: 1 });
    this.cleanup(now);
    return decideRateLimit(1, rule, now);
  }

  windowCount(): number {
    return this.windows.size;
  }

  private cleanup(now: number): void {
    const expired = [...this.windows.entries()]
      .filter(([, window]) => window.end <= now)
      .sort(([, a], [, b]) => a.end - b.end)
      .slice(0, RATE_LIMIT_CLEANUP_BATCH);
    for (const [id] of expired) this.windows.delete(id);
  }
}
