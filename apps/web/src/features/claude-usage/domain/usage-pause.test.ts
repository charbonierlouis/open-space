import { describe, expect, it } from "vitest";
import { UNKNOWN_RESET_RETRY_MS, usagePause } from "./usage-pause";
import type { UsageState, WindowUsage } from "./claude-usage";

const limit = (resetsAt: number | null): WindowUsage => ({
  percent: 100,
  resetsAt,
  level: "limit_reached",
});
const usage = (session: WindowUsage | null, week: WindowUsage | null = null): UsageState => ({
  kind: "available",
  observedAt: 1_000,
  session,
  week,
});

describe("usagePause", () => {
  it("en pause jusqu'à la remise à zéro quand une fenêtre a atteint la limite", () => {
    expect(usagePause(usage(limit(50_000)), 2_000)).toEqual({
      window: "session",
      resumesAt: 50_000,
    });
  });

  it("reprend seule : plus de pause quand resetsAt est passé", () => {
    expect(usagePause(usage(limit(50_000)), 50_000)).toBeNull();
  });

  it("proche de la limite n'est pas une pause", () => {
    const near: WindowUsage = { percent: 90, resetsAt: 50_000, level: "near_limit" };
    expect(usagePause(usage(near), 2_000)).toBeNull();
  });

  it("deux fenêtres atteintes : la reprise attend la plus tardive", () => {
    expect(usagePause(usage(limit(50_000), limit(90_000)), 2_000)).toEqual({
      window: "week",
      resumesAt: 90_000,
    });
  });

  it("remise à zéro inconnue : nouvel essai après un délai plutôt qu'une pause sans fin", () => {
    expect(usagePause(usage(limit(null)), 2_000)).toEqual({
      window: "session",
      resumesAt: 1_000 + UNKNOWN_RESET_RETRY_MS,
    });
    expect(usagePause(usage(limit(null)), 1_000 + UNKNOWN_RESET_RETRY_MS)).toBeNull();
  });

  it("jamais de pause sans abonnement ou sans observation", () => {
    expect(usagePause({ kind: "unavailable" }, 0)).toBeNull();
    expect(usagePause({ kind: "unknown" }, 0)).toBeNull();
  });
});
