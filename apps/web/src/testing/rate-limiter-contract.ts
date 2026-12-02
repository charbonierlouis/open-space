import { describe, expect, it } from "vitest";
import type { RateLimiter } from "@/features/organisation/application/rate-limiter";
import { FakeClock } from "./fake-clock";

export interface RateLimiterWorld {
  readonly limiter: RateLimiter;
  readonly clock: FakeClock;
  /** Nombre de fenêtres conservées (pour vérifier le nettoyage). */
  windowCount(): Promise<number>;
}

const RULE = { limit: 3, windowMs: 60_000 };

/**
 * Suite de contrat du limiteur : faux en mémoire ET Drizzle (PGlite, Postgres réel). `create`
 * renvoie un limiteur sur une base vide, dont l'horloge démarre à 125 000 ms.
 */
export function describeRateLimiterContract(
  name: string,
  create: () => RateLimiterWorld | Promise<RateLimiterWorld>,
): void {
  describe(`contrat du limiteur de débit : ${name}`, () => {
    it("autorise jusqu'à la limite puis refuse avec le délai avant la prochaine fenêtre", async () => {
      const { limiter } = await create();
      for (const remaining of [2, 1, 0]) {
        expect(await limiter.hit("user:a", RULE)).toEqual({ allowed: true, remaining });
      }
      expect(await limiter.hit("user:a", RULE)).toEqual({ allowed: false, retryAfterSeconds: 55 });
      expect(await limiter.hit("user:a", RULE)).toEqual({ allowed: false, retryAfterSeconds: 55 });
    });

    it("compte chaque clé à part", async () => {
      const { limiter } = await create();
      for (let i = 0; i < 3; i += 1) await limiter.hit("user:a", RULE);
      expect((await limiter.hit("user:a", RULE)).allowed).toBe(false);
      expect((await limiter.hit("user:b", RULE)).allowed).toBe(true);
    });

    it("repart de zéro à la fenêtre suivante", async () => {
      const { limiter, clock } = await create();
      for (let i = 0; i < 4; i += 1) await limiter.hit("user:a", RULE);
      clock.advance(55_000);
      expect(await limiter.hit("user:a", RULE)).toEqual({ allowed: true, remaining: 2 });
    });

    it("sous une rafale concurrente, exactement `limit` requêtes passent", async () => {
      const { limiter } = await create();
      const decisions = await Promise.all(
        Array.from({ length: 12 }, () => limiter.hit("user:burst", RULE)),
      );
      expect(decisions.filter((decision) => decision.allowed)).toHaveLength(3);
    });

    it("supprime les fenêtres expirées, par lots bornés, sans toucher aux fenêtres vivantes", async () => {
      const { limiter, clock, windowCount } = await create();
      // 120 clés écrites dans la fenêtre courante.
      for (let i = 0; i < 120; i += 1) await limiter.hit(`user:${i}`, RULE);
      expect(await windowCount()).toBe(120);
      clock.advance(60_000);
      // Une première écriture de la nouvelle fenêtre déclenche UN nettoyage, borné (50 lignes).
      await limiter.hit("user:new", RULE);
      expect(await windowCount()).toBe(120 + 1 - 50);
      await limiter.hit("user:new2", RULE);
      expect(await windowCount()).toBe(120 + 2 - 100);
      // La fenêtre vivante n'est jamais supprimée.
      expect((await limiter.hit("user:new", RULE)).allowed).toBe(true);
    });
  });
}
