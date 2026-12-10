import { describe, expect, it } from "vitest";
import type { UsageState, WindowUsage } from "../domain/claude-usage";
import {
  PAUSED_AGENT_LABEL,
  USAGE_ALERT_ACTIONS,
  alertView,
  gaugeView,
  pauseView,
  panelUsageView,
  resetLabel,
} from "./usage-view";

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 0, day, hour, minute).getTime();
const NOW = at(5, 10, 0);

const win = (over: Partial<WindowUsage> = {}): WindowUsage => ({
  percent: 62,
  resetsAt: at(5, 14, 30),
  level: "normal",
  ...over,
});
const usage = (session: WindowUsage | null, week: WindowUsage | null = null): UsageState => ({
  kind: "available",
  observedAt: NOW,
  session,
  week,
});
const input = (state: UsageState, over: Record<string, unknown> = {}) => ({
  linked: true,
  negotiatedVersion: 14,
  usage: state,
  now: NOW,
  ...over,
});

describe("resetLabel", () => {
  it("même jour : à l'heure", () => {
    expect(resetLabel(at(5, 14, 30), NOW)).toBe("à 14 h 30");
  });
  it("lendemain : demain à l'heure", () => {
    expect(resetLabel(at(6, 9, 5), NOW)).toBe("demain à 9 h 05");
  });
  it("plus loin : le jour de la semaine", () => {
    // 2026-01-09 est un vendredi
    expect(resetLabel(at(9, 9, 0), NOW)).toBe("vendredi à 9 h 00");
  });
});

describe("gaugeView", () => {
  it("affiche le pourcentage de la fenêtre la plus chargée", () => {
    const view = gaugeView(input(usage(win(), win({ percent: 71 }))));
    expect(view).toMatchObject({ valueText: "71 %", percent: 71, level: "normal" });
    expect(view.accessibleLabel).toBe("Utilisation Claude : 71 %. Ouvrir Ma journée");
  });

  it("indicateur à trois états quand le pourcentage est absent", () => {
    expect(gaugeView(input(usage(win({ percent: null })))).valueText).toBe("Normale");
    expect(gaugeView(input(usage(win({ percent: null, level: "near_limit" })))).valueText).toBe(
      "Proche de la limite",
    );
    expect(gaugeView(input(usage(win({ percent: null, level: "limit_reached" })))).valueText).toBe(
      "Limite atteinte",
    );
  });

  it("la limite atteinte colore la jauge en danger, la proximité en alerte", () => {
    expect(gaugeView(input(usage(win({ percent: 85, level: "near_limit" })))).tone).toBe("warning");
    expect(gaugeView(input(usage(win({ percent: 100, level: "limit_reached" })))).tone).toBe(
      "danger",
    );
  });

  it("assistant trop ancien (< 14) : pas de jauge, jamais de chiffre", () => {
    const view = gaugeView(input(usage(win()), { negotiatedVersion: 13 }));
    expect(view.valueText).toBeNull();
    expect(view.percent).toBeNull();
  });

  it("compte sans abonnement ou rien d'observé : pas de valeur", () => {
    expect(gaugeView(input({ kind: "unavailable" })).valueText).toBeNull();
    expect(gaugeView(input({ kind: "unknown" })).valueText).toBeNull();
    expect(gaugeView(input({ kind: "unknown" })).accessibleLabel).toBe(
      "Utilisation Claude : en attente. Ouvrir Ma journée",
    );
  });

  it("n'emploie jamais le mot « tokens »", () => {
    const labels = [
      gaugeView(input(usage(win()))).accessibleLabel,
      gaugeView(input({ kind: "unavailable" })).accessibleLabel,
    ].join(" ");
    expect(labels.toLowerCase()).not.toContain("token");
  });
});

describe("panelUsageView", () => {
  it("session et semaine : pourcentage, barre et remise à zéro", () => {
    const view = panelUsageView(input(usage(win(), win({ percent: 30, resetsAt: at(9, 9, 0) }))));
    expect(view.notice).toBeNull();
    expect(view.rows).toEqual([
      {
        id: "session",
        title: "Session en cours",
        valueText: "62 %",
        barPercent: 62,
        level: "normal",
        resetText: "Remise à zéro à 14 h 30",
      },
      {
        id: "week",
        title: "Cette semaine",
        valueText: "30 %",
        barPercent: 30,
        level: "normal",
        resetText: "Remise à zéro vendredi à 9 h 00",
      },
    ]);
  });

  it("sans pourcentage : niveau en mots, pas de barre ; sans remise à zéro : pas de ligne", () => {
    const [row] = panelUsageView(
      input(usage(win({ percent: null, resetsAt: null, level: "near_limit" }))),
    ).rows;
    expect(row).toMatchObject({
      valueText: "Proche de la limite",
      barPercent: null,
      resetText: null,
    });
  });

  it("remise à zéro locale : une fenêtre passée repart à 0 %", () => {
    const [row] = panelUsageView(
      input(usage(win({ percent: 100, level: "limit_reached", resetsAt: at(5, 9, 0) }))),
    ).rows;
    expect(row).toMatchObject({ valueText: "0 %", level: "normal", resetText: null });
  });

  it("explique l'absence de chiffres sans jargon", () => {
    expect(panelUsageView(input(usage(win()), { negotiatedVersion: 13 })).notice).toBe(
      "Mettez à jour l'assistant pour voir l'utilisation.",
    );
    expect(panelUsageView(input({ kind: "unavailable" })).notice).toBe(
      "Utilisation non suivie avec ce type de compte.",
    );
    expect(panelUsageView(input({ kind: "unknown" })).notice).toBe(
      "L'utilisation apparaîtra dès que vos agents auront travaillé.",
    );
    expect(panelUsageView(input(usage(null, null))).notice).toBe(
      "L'utilisation apparaîtra dès que vos agents auront travaillé.",
    );
    expect(panelUsageView(input({ kind: "unknown" }, { linked: false })).notice).toBe(
      "Reliez votre ordinateur pour voir l'utilisation.",
    );
  });
});

describe("bannières", () => {
  it("alerte à 80 % : les fenêtres concernées et deux actions", () => {
    const alert = {
      windows: [
        { kind: "session" as const, percent: 85, resetsAt: null },
        { kind: "week" as const, percent: null, resetsAt: null },
      ],
    };
    expect(alertView(alert).message).toBe(
      "Vous approchez de la limite d'utilisation de Claude (session : 85 %, semaine).",
    );
    expect(USAGE_ALERT_ACTIONS).toEqual({ detail: "Voir le détail", dismiss: "Compris" });
  });

  it("pause : dit quand les agents reprennent seuls", () => {
    expect(pauseView({ window: "session", resumesAt: at(5, 14, 30) }, NOW).message).toBe(
      "Limite d'utilisation atteinte : vos agents sont en pause et reprendront seuls à 14 h 30.",
    );
    expect(pauseView({ window: "week", resumesAt: at(6, 9, 0) }, NOW).message).toContain(
      "reprendront seuls demain à 9 h 00",
    );
  });

  it("libellé d'un agent en pause", () => {
    expect(PAUSED_AGENT_LABEL).toBe("En pause : limite d'utilisation");
  });
});
