import { describe, expect, it } from "vitest";
import type { DaySummary } from "../domain/day-summary";
import {
  agentDayLine,
  comparisonText,
  dayBarView,
  dayPanelView,
  formatWorkTime,
  timeOfDay,
} from "./day-view";

const MIN = 60_000;
const at = (hour: number, minute = 0) => new Date(2026, 0, 5, hour, minute).getTime();

describe("heure de la journée", () => {
  it("heure locale, minutes sur deux chiffres", () => {
    expect(timeOfDay(at(9, 5))).toBe("9 h 05");
    expect(timeOfDay(at(14, 30))).toBe("14 h 30");
  });
});

describe("formatWorkTime", () => {
  it.each([
    [0, "0 min"],
    [1, "moins d'1 min"],
    [30_000, "moins d'1 min"],
    [59_999, "moins d'1 min"],
    [60_000, "1 min"],
    [45 * MIN, "45 min"],
    [60 * MIN, "1 h 00"],
    [72 * MIN, "1 h 12"],
    [5 * 60 * MIN + 5 * MIN, "5 h 05"],
  ])("%s ms → %s", (ms, text) => {
    expect(formatWorkTime(ms)).toBe(text);
  });
});

describe("comparisonText", () => {
  it("plus, moins ou autant qu'hier", () => {
    expect(comparisonText(5, 3)).toBe("+2 par rapport à hier");
    expect(comparisonText(1, 4)).toBe("−3 par rapport à hier");
    expect(comparisonText(2, 2)).toBe("Comme hier");
    expect(comparisonText(0, 0)).toBe("Comme hier");
  });
});

describe("dayBarView", () => {
  it("heure, agents au travail et tâches finies, avec libellés accessibles", () => {
    expect(dayBarView({ now: at(9, 5), working: 2, finishedToday: 3 })).toEqual({
      time: "9 h 05",
      working: { text: "2 au travail", label: "2 agents au travail" },
      finished: { text: "3", label: "3 tâches finies aujourd'hui" },
    });
  });

  it("singulier, zéro", () => {
    const view = dayBarView({ now: at(9), working: 1, finishedToday: 1 });
    expect(view.working.label).toBe("1 agent au travail");
    expect(view.finished.label).toBe("1 tâche finie aujourd'hui");
    expect(dayBarView({ now: at(9), working: 0, finishedToday: 0 }).working.text).toBe("Au repos");
    expect(dayBarView({ now: at(9), working: 0, finishedToday: 0 }).finished.label).toBe(
      "Aucune tâche finie aujourd'hui",
    );
  });

  it("tâches finies inconnues : pas de nombre", () => {
    const view = dayBarView({ now: at(9), working: 0, finishedToday: null });
    expect(view.finished.text).toBe("–");
    expect(view.finished.label).toBe("Tâches finies aujourd'hui : en cours de lecture");
  });
});

describe("dayPanelView", () => {
  const summary: DaySummary = {
    finishedToday: 5,
    finishedYesterday: 3,
    workMs: 130 * MIN,
    byAgent: [
      { agentId: "a1", workMs: 100 * MIN, sharePercent: 77 },
      { agentId: "a2", workMs: 30 * MIN, sharePercent: 23 },
    ],
  };
  const names = { a1: "Camille", a2: "Ravi" };

  it("trois chiffres et classement nommé", () => {
    const view = dayPanelView({ summary, names, working: 2 });
    expect(view.figures).toEqual([
      { id: "finished", label: "Tâches finies", value: "5", detail: "+2 par rapport à hier" },
      { id: "working", label: "Agents au travail", value: "2", detail: null },
      { id: "time", label: "Temps de travail", value: "2 h 10", detail: null },
    ]);
    expect(view.ranking).toEqual([
      { agentId: "a1", name: "Camille", percent: 77, workText: "1 h 40" },
      { agentId: "a2", name: "Ravi", percent: 23, workText: "30 min" },
    ]);
    expect(view.rankingEmpty).toBeNull();
  });

  it("des agents sous la minute : lignes et total restent cohérents", () => {
    const tiny: DaySummary = {
      finishedToday: 2,
      finishedYesterday: 0,
      workMs: 50_000,
      byAgent: [
        { agentId: "a1", workMs: 30_000, sharePercent: 60 },
        { agentId: "a2", workMs: 20_000, sharePercent: 40 },
      ],
    };
    const view = dayPanelView({ summary: tiny, names, working: 0 });
    expect(view.ranking.map((row) => row.workText)).toEqual(["moins d'1 min", "moins d'1 min"]);
    expect(view.figures[2]?.value).toBe("moins d'1 min");
  });

  it("journal partiel : le dit", () => {
    expect(dayPanelView({ summary, names, working: 0, partial: true }).partialNotice).toBe(
      "Chiffres partiels : le journal est trop long pour être lu en entier.",
    );
    expect(dayPanelView({ summary, names, working: 0 }).partialNotice).toBeNull();
  });

  it("agent inconnu (renvoyé) : nom de repli ; classement vide : message", () => {
    expect(dayPanelView({ summary, names: {}, working: 0 }).ranking[0]?.name).toBe("Ancien agent");
    const empty = dayPanelView({
      summary: { ...summary, byAgent: [], workMs: 0 },
      names,
      working: 0,
    });
    expect(empty.rankingEmpty).toBe("Personne n'a encore travaillé aujourd'hui.");
  });

  it("sans résumé : chiffres en attente", () => {
    const view = dayPanelView({ summary: null, names, working: 1 });
    expect(view.figures.map((f) => f.value)).toEqual(["–", "1", "–"]);
  });
});

describe("agentDayLine : panneau de l'agent", () => {
  it("temps de travail et part, en vocabulaire « utilisation »", () => {
    expect(agentDayLine({ workMs: 72 * MIN, sharePercent: 42 })).toBe(
      "Aujourd'hui : 1 h 12 de travail · 42 % du travail de l'équipe",
    );
  });
  it("n'a pas travaillé", () => {
    expect(agentDayLine(null)).toBeNull();
  });
});
