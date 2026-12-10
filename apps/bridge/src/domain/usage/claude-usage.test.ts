import type { ClaudeUsage } from "@open-space/shared/domain";
import { MAX_USAGE_RESET_HORIZON_MS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  UNAVAILABLE_USAGE,
  UNKNOWN_USAGE,
  nextResetAt,
  observeUsage,
  resetExpiredWindows,
  usageChanged,
} from "./claude-usage";

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
/** `resetsAt` du SDK : secondes depuis l'epoch. */
const inSeconds = (ms: number) => (NOW + ms) / 1000;

describe("observeUsage : une fenêtre observée (#15)", () => {
  it("session : fraction × 100 arrondie vers le bas, remise à zéro en ms, niveau normal", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [
        {
          limit: "five_hour",
          utilization: 0.456,
          resetsAt: inSeconds(2 * HOUR),
          status: "allowed",
        },
      ],
      NOW,
    );
    expect(usage).toEqual({
      status: "available",
      observedAt: NOW,
      session: { percent: 45, resetsAt: NOW + 2 * HOUR, level: "normal" },
    });
  });

  it("tolère l'erreur d'arrondi des flottants (0,29 × 100 = 28,999…)", () => {
    const usage = observeUsage(UNKNOWN_USAGE, [{ limit: "five_hour", utilization: 0.29 }], NOW);
    expect(usage).toMatchObject({ session: { percent: 29 } });
  });

  it("borne le pourcentage à 0–100 (la fraction peut dépasser 1)", () => {
    const over = observeUsage(UNKNOWN_USAGE, [{ limit: "five_hour", utilization: 1.37 }], NOW);
    expect(over).toMatchObject({ session: { percent: 100, level: "limit_reached" } });
    const negative = observeUsage(UNKNOWN_USAGE, [{ limit: "five_hour", utilization: -0.2 }], NOW);
    expect(negative).toMatchObject({ session: { percent: 0, level: "normal" } });
  });

  it("niveau : 80 % proche de la limite, 79 % normal, 100 % atteinte", () => {
    const level = (utilization: number) => {
      const usage = observeUsage(UNKNOWN_USAGE, [{ limit: "five_hour", utilization }], NOW);
      return usage.status === "available" ? usage.session?.level : undefined;
    };
    expect(level(0.79)).toBe("normal");
    expect(level(0.8)).toBe("near_limit");
    expect(level(0.99)).toBe("near_limit");
    expect(level(1)).toBe("limit_reached");
  });

  it("le refus du serveur (rejected) fait foi, même sans pourcentage", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "five_hour", status: "rejected", resetsAt: inSeconds(HOUR) }],
      NOW,
    );
    expect(usage).toMatchObject({
      session: { resetsAt: NOW + HOUR, level: "limit_reached" },
    });
    expect(usage.status === "available" && usage.session && "percent" in usage.session).toBe(false);
  });

  it("allowed_warning sans pourcentage : proche de la limite ; avec pourcentage, seul le pourcentage compte", () => {
    const sans = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "five_hour", status: "allowed_warning" }],
      NOW,
    );
    expect(sans).toMatchObject({ session: { level: "near_limit" } });
    const avec = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "five_hour", utilization: 0.5, status: "allowed_warning" }],
      NOW,
    );
    expect(avec).toMatchObject({ session: { percent: 50, level: "normal" } });
  });

  it("ignore une remise à zéro invalide (non finie, au-delà de l'horizon) sans perdre la fenêtre", () => {
    const horizon = (NOW + MAX_USAGE_RESET_HORIZON_MS + 1000) / 1000;
    for (const resetsAt of [Number.NaN, Number.POSITIVE_INFINITY, horizon]) {
      const usage = observeUsage(
        UNKNOWN_USAGE,
        [{ limit: "five_hour", utilization: 0.5, resetsAt }],
        NOW,
      );
      expect(usage).toEqual({
        status: "available",
        observedAt: NOW,
        session: { percent: 50, level: "normal" },
      });
    }
  });

  it("ignore une utilisation non finie", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "five_hour", utilization: Number.NaN, status: "allowed_warning" }],
      NOW,
    );
    expect(usage).toMatchObject({ session: { level: "near_limit" } });
  });

  it("aucune lecture exploitable : l'état précédent est conservé", () => {
    expect(observeUsage(UNKNOWN_USAGE, [], NOW)).toBe(UNKNOWN_USAGE);
    expect(observeUsage(UNAVAILABLE_USAGE, [], NOW)).toBe(UNAVAILABLE_USAGE);
  });

  it("un refus sans aucune donnée de fenêtre ne fait jamais sortir de « indisponible »", () => {
    expect(observeUsage(UNAVAILABLE_USAGE, [{ limit: "five_hour", status: "rejected" }], NOW)).toBe(
      UNAVAILABLE_USAGE,
    );
  });

  it("une limite d'abonnement observée remplace « indisponible »", () => {
    const usage = observeUsage(UNAVAILABLE_USAGE, [{ limit: "five_hour", utilization: 0.1 }], NOW);
    expect(usage.status).toBe("available");
  });
});

describe("observeUsage : la semaine (#15)", () => {
  it("son pourcentage et sa remise à zéro sont ceux de la limite globale seven_day", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "seven_day", utilization: 0.83, resetsAt: inSeconds(48 * HOUR) }],
      NOW,
    );
    expect(usage).toEqual({
      status: "available",
      observedAt: NOW,
      week: { percent: 83, resetsAt: NOW + 48 * HOUR, level: "near_limit" },
    });
  });

  it("son niveau est le plus haut des limites hebdomadaires de la même observation", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [
        { limit: "seven_day", utilization: 0.2, resetsAt: inSeconds(48 * HOUR) },
        { limit: "seven_day_scoped", utilization: 0.9, resetsAt: inSeconds(24 * HOUR) },
      ],
      NOW,
    );
    expect(usage).toMatchObject({
      week: { percent: 20, resetsAt: NOW + 48 * HOUR, level: "near_limit" },
    });
  });

  it("limite par modèle atteinte : la semaine est atteinte, remise à zéro de cette limite", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [
        { limit: "seven_day", utilization: 0.2, resetsAt: inSeconds(48 * HOUR) },
        { limit: "seven_day_scoped", status: "rejected", resetsAt: inSeconds(24 * HOUR) },
      ],
      NOW,
    );
    expect(usage).toMatchObject({
      week: { percent: 20, resetsAt: NOW + 24 * HOUR, level: "limit_reached" },
    });
  });

  it("une limite par modèle seule ne baisse pas le niveau déjà connu et garde le pourcentage global", () => {
    const first = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "seven_day", utilization: 0.85, resetsAt: inSeconds(48 * HOUR) }],
      NOW,
    );
    const next = observeUsage(first, [{ limit: "seven_day_scoped", utilization: 0.1 }], NOW + 1000);
    expect(next).toMatchObject({
      week: { percent: 85, resetsAt: NOW + 48 * HOUR, level: "near_limit" },
    });
  });
});

describe("observeUsage : fusion avec l'état précédent (#15)", () => {
  it("l'observation de la seule fenêtre limitante n'efface pas l'autre", () => {
    const first = observeUsage(
      UNKNOWN_USAGE,
      [
        { limit: "five_hour", utilization: 0.3, resetsAt: inSeconds(HOUR) },
        { limit: "seven_day", utilization: 0.5, resetsAt: inSeconds(48 * HOUR) },
      ],
      NOW,
    );
    const next = observeUsage(first, [{ limit: "five_hour", utilization: 0.4 }], NOW + 1000);
    expect(next).toEqual({
      status: "available",
      observedAt: NOW + 1000,
      session: { percent: 40, resetsAt: NOW + HOUR, level: "normal" },
      week: { percent: 50, resetsAt: NOW + 48 * HOUR, level: "normal" },
    });
  });

  it("le niveau observé remplace l'ancien (la limite se desserre)", () => {
    const reached = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "five_hour", status: "rejected", resetsAt: inSeconds(HOUR) }],
      NOW,
    );
    const next = observeUsage(
      reached,
      [{ limit: "five_hour", utilization: 0.1, status: "allowed" }],
      NOW + 1000,
    );
    expect(next).toMatchObject({ session: { percent: 10, level: "normal" } });
  });
});

describe("remise à zéro (#15)", () => {
  it("une fenêtre dont la remise à zéro est passée repart à 0 %, normale", () => {
    const usage: ClaudeUsage = {
      status: "available",
      observedAt: NOW,
      session: { percent: 100, resetsAt: NOW + HOUR, level: "limit_reached" },
      week: { percent: 40, resetsAt: NOW + 48 * HOUR, level: "normal" },
    };
    expect(resetExpiredWindows(usage, NOW + HOUR)).toEqual({
      status: "available",
      observedAt: NOW,
      session: { percent: 0, level: "normal" },
      week: { percent: 40, resetsAt: NOW + 48 * HOUR, level: "normal" },
    });
  });

  it("rien à remettre à zéro : renvoie le même objet", () => {
    const usage: ClaudeUsage = {
      status: "available",
      observedAt: NOW,
      session: { percent: 10, resetsAt: NOW + HOUR, level: "normal" },
    };
    expect(resetExpiredWindows(usage, NOW + 1)).toBe(usage);
    expect(resetExpiredWindows(UNKNOWN_USAGE, NOW)).toBe(UNKNOWN_USAGE);
  });

  it("une observation dont la remise à zéro est déjà passée est remise à zéro aussitôt", () => {
    const usage = observeUsage(
      UNKNOWN_USAGE,
      [{ limit: "five_hour", status: "rejected", resetsAt: (NOW - 1000) / 1000 }],
      NOW,
    );
    expect(usage).toMatchObject({ session: { percent: 0, level: "normal" } });
  });

  it("prochaine remise à zéro : la plus proche des fenêtres, absente si inconnue", () => {
    expect(
      nextResetAt({
        status: "available",
        observedAt: NOW,
        session: { percent: 1, resetsAt: NOW + 2 * HOUR, level: "normal" },
        week: { percent: 1, resetsAt: NOW + HOUR, level: "normal" },
      }),
    ).toBe(NOW + HOUR);
    expect(
      nextResetAt({ status: "available", observedAt: NOW, session: { level: "normal" } }),
    ).toBeUndefined();
    expect(nextResetAt(UNKNOWN_USAGE)).toBeUndefined();
    expect(nextResetAt(UNAVAILABLE_USAGE)).toBeUndefined();
  });
});

describe("usageChanged (#15)", () => {
  const base: ClaudeUsage = {
    status: "available",
    observedAt: NOW,
    session: { percent: 10, resetsAt: NOW + HOUR, level: "normal" },
  };

  it("ignore observedAt", () => {
    expect(usageChanged(base, { ...base, observedAt: NOW + 5000 })).toBe(false);
  });

  it("voit un pourcentage, un niveau, une remise à zéro ou une fenêtre qui change", () => {
    expect(usageChanged(base, { ...base, session: { ...base.session!, percent: 11 } })).toBe(true);
    expect(
      usageChanged(base, { ...base, session: { ...base.session!, level: "near_limit" } }),
    ).toBe(true);
    expect(usageChanged(base, { ...base, session: { ...base.session!, resetsAt: NOW } })).toBe(
      true,
    );
    expect(usageChanged(base, { ...base, week: { level: "normal" } })).toBe(true);
  });

  it("voit un changement de statut", () => {
    expect(usageChanged(UNKNOWN_USAGE, UNAVAILABLE_USAGE)).toBe(true);
    expect(usageChanged(UNKNOWN_USAGE, UNKNOWN_USAGE)).toBe(false);
    expect(usageChanged(UNKNOWN_USAGE, base)).toBe(true);
  });
});
