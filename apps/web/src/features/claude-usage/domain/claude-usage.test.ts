import { describe, expect, it } from "vitest";
import {
  UNKNOWN_USAGE,
  settleUsage,
  worstWindow,
  type UsageState,
  type WindowUsage,
} from "./claude-usage";

const window = (over: Partial<WindowUsage> = {}): WindowUsage => ({
  percent: 40,
  resetsAt: 10_000,
  level: "normal",
  ...over,
});
const available = (over: Partial<Extract<UsageState, { kind: "available" }>> = {}): UsageState => ({
  kind: "available",
  observedAt: 1_000,
  session: window(),
  week: null,
  ...over,
});

describe("settleUsage : remise à zéro locale", () => {
  it("laisse une fenêtre dont la remise à zéro n'est pas passée", () => {
    const usage = available();
    expect(settleUsage(usage, 9_999)).toBe(usage);
  });

  it("remet à zéro une fenêtre dont resetsAt est passé, sans attendre une observation", () => {
    const usage = available({ session: window({ percent: 100, level: "limit_reached" }) });
    expect(settleUsage(usage, 10_000)).toMatchObject({
      session: { percent: 0, resetsAt: null, level: "normal" },
    });
  });

  it("garde un pourcentage absent absent (indicateur à trois états)", () => {
    const usage = available({ session: window({ percent: null, level: "near_limit" }) });
    expect(settleUsage(usage, 20_000)).toMatchObject({
      session: { percent: null, level: "normal" },
    });
  });

  it("ne touche pas une fenêtre sans remise à zéro connue", () => {
    const usage = available({ session: window({ resetsAt: null }) });
    expect(settleUsage(usage, 9e12)).toBe(usage);
  });

  it("laisse intacts les états sans fenêtre", () => {
    expect(settleUsage(UNKNOWN_USAGE, 1)).toBe(UNKNOWN_USAGE);
    expect(settleUsage({ kind: "unavailable" }, 1)).toEqual({ kind: "unavailable" });
  });
});

describe("worstWindow", () => {
  it("choisit la fenêtre au niveau le plus haut, puis au pourcentage le plus haut", () => {
    const session = window({ percent: 90, level: "near_limit" });
    const week = window({ percent: 30, level: "normal" });
    expect(worstWindow(available({ session, week }))).toEqual({ kind: "session", window: session });
    const week2 = window({ percent: 95, level: "near_limit" });
    expect(worstWindow(available({ session, week: week2 }))?.kind).toBe("week");
  });

  it("renvoie null sans fenêtre ou sans abonnement", () => {
    expect(worstWindow(available({ session: null }))).toBeNull();
    expect(worstWindow(UNKNOWN_USAGE)).toBeNull();
  });
});
