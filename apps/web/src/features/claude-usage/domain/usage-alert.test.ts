import { describe, expect, it } from "vitest";
import type { UsageState, WindowUsage } from "./claude-usage";
import { dismissAlert, forgetStaleDismissals, pendingAlert } from "./usage-alert";

const near = (percent = 85, resetsAt: number | null = 50_000): WindowUsage => ({
  percent,
  resetsAt,
  level: "near_limit",
});
const normal: WindowUsage = { percent: 10, resetsAt: 50_000, level: "normal" };
const usage = (session: WindowUsage | null, week: WindowUsage | null = null): UsageState => ({
  kind: "available",
  observedAt: 1_000,
  session,
  week,
});

describe("pendingAlert", () => {
  it("alerte quand une fenêtre est proche de la limite", () => {
    expect(pendingAlert(usage(near()), {}, 2_000)).toEqual({
      windows: [{ kind: "session", percent: 85, resetsAt: 50_000 }],
    });
  });

  it("aucune alerte sous le seuil, à la limite atteinte (c'est la pause) ou sans abonnement", () => {
    expect(pendingAlert(usage(normal), {}, 2_000)).toBeNull();
    expect(
      pendingAlert(usage({ percent: 100, resetsAt: 5, level: "limit_reached" }), {}, 2_000),
    ).toBeNull();
    expect(pendingAlert({ kind: "unavailable" }, {}, 2_000)).toBeNull();
  });

  it("ne revient pas après « Compris » tant que la fenêtre n'est pas remise à zéro", () => {
    const state = usage(near());
    const dismissed = dismissAlert({}, state, 2_000);
    expect(pendingAlert(state, dismissed, 2_000)).toBeNull();
    // le pourcentage bouge, le niveau reste : toujours rien
    expect(pendingAlert(usage(near(92)), dismissed, 3_000)).toBeNull();
  });

  it("revient quand la fenêtre a été remise à zéro puis remonte", () => {
    const dismissed = dismissAlert({}, usage(near()), 2_000);
    const pruned = forgetStaleDismissals(dismissed, usage(normal), 3_000);
    expect(pendingAlert(usage(near(81, 90_000)), pruned, 4_000)).not.toBeNull();
  });

  it("revient quand le cycle a changé (autre remise à zéro) même sans passer par normal", () => {
    const dismissed = dismissAlert({}, usage(near()), 2_000);
    expect(pendingAlert(usage(near(85, 90_000)), dismissed, 4_000)).not.toBeNull();
  });

  it("une remise à zéro inconnue d'un côté ne rouvre pas l'alerte", () => {
    const dismissed = dismissAlert({}, usage(near(85, null)), 2_000);
    expect(pendingAlert(usage(near(85, 50_000)), dismissed, 3_000)).toBeNull();
  });

  it("la semaine et la session s'acquittent séparément", () => {
    const state = usage(near(), near(88, 70_000));
    const dismissed = dismissAlert({}, usage(near()), 2_000);
    expect(pendingAlert(state, dismissed, 2_000)?.windows.map((w) => w.kind)).toEqual(["week"]);
  });
});

describe("forgetStaleDismissals", () => {
  it("garde la référence quand rien ne change", () => {
    const dismissed = dismissAlert({}, usage(near()), 2_000);
    expect(forgetStaleDismissals(dismissed, usage(near(90)), 3_000)).toBe(dismissed);
  });

  it("oublie une fenêtre dont le niveau a changé ou qui a disparu", () => {
    const dismissed = dismissAlert({}, usage(near()), 2_000);
    expect(forgetStaleDismissals(dismissed, usage(null), 3_000)).toEqual({});
    expect(
      forgetStaleDismissals(
        dismissed,
        usage({ percent: 100, resetsAt: 50_000, level: "limit_reached" }),
        3_000,
      ),
    ).toEqual({});
  });

  it("oublie quand la remise à zéro locale est passée", () => {
    const dismissed = dismissAlert({}, usage(near()), 2_000);
    expect(forgetStaleDismissals(dismissed, usage(near()), 50_000)).toEqual({});
  });
});
