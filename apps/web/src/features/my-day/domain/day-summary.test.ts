import { describe, expect, it } from "vitest";
import { startOfDay, startOfPreviousDay } from "./day";
import { agentDay, summariseDay, type JournalRecord } from "./day-summary";

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 0, day, hour, minute).getTime();
const NOW = at(5, 16, 0);
const MIN = 60_000;

const rec = (
  time: number,
  kind: string,
  taskId: string,
  agentId: string | null = "a1",
): JournalRecord => ({ at: time, kind, taskId, agentId });

describe("jours", () => {
  it("minuit local du jour et du jour précédent", () => {
    expect(startOfDay(NOW)).toBe(at(5, 0));
    expect(startOfPreviousDay(NOW)).toBe(at(4, 0));
  });

  it("le jour précédent passe le 1er du mois", () => {
    expect(startOfPreviousDay(new Date(2026, 2, 1, 8).getTime())).toBe(
      new Date(2026, 1, 28).getTime(),
    );
  });
});

describe("summariseDay : tâches finies", () => {
  it("compte les tâches finies aujourd'hui et hier", () => {
    const summary = summariseDay(
      [
        rec(at(5, 9), "task.completed", "t1"),
        rec(at(5, 11), "task.completed", "t2"),
        rec(at(4, 15), "task.completed", "t3"),
        rec(at(3, 15), "task.completed", "t4"),
      ],
      NOW,
      [],
    );
    expect(summary).toMatchObject({ finishedToday: 2, finishedYesterday: 1 });
  });

  it("ne compte ni les échecs ni les démarrages", () => {
    const summary = summariseDay(
      [rec(at(5, 9), "task.started", "t1"), rec(at(5, 10), "task.failed", "t1")],
      NOW,
      [],
    );
    expect(summary.finishedToday).toBe(0);
  });

  it("sans entrée : tout à zéro", () => {
    expect(summariseDay([], NOW, [])).toEqual({
      finishedToday: 0,
      finishedYesterday: 0,
      workMs: 0,
      byAgent: [],
    });
  });
});

describe("summariseDay : temps de travail et part de chacun", () => {
  it("associe chaque démarrage à la fin de la même tâche", () => {
    const summary = summariseDay(
      [
        rec(at(5, 9, 0), "task.started", "t1", "a1"),
        rec(at(5, 9, 30), "task.completed", "t1", "a1"),
        rec(at(5, 10, 0), "task.started", "t2", "a2"),
        rec(at(5, 10, 10), "task.failed", "t2", "a2"),
      ],
      NOW,
      [],
    );
    expect(summary.workMs).toBe(40 * MIN);
    expect(summary.byAgent).toEqual([
      { agentId: "a1", workMs: 30 * MIN, sharePercent: 75 },
      { agentId: "a2", workMs: 10 * MIN, sharePercent: 25 },
    ]);
  });

  it("une question (#327) termine la session : l'attente de la réponse n'est pas du travail", () => {
    const summary = summariseDay(
      [rec(at(5, 9, 0), "task.started", "t1"), rec(at(5, 9, 10), "task.question", "t1")],
      NOW,
      [],
    );
    expect(summary.workMs).toBe(10 * MIN);
  });

  it("insensible à l'ordre des entrées (le journal arrive du plus récent au plus ancien)", () => {
    const summary = summariseDay(
      [rec(at(5, 9, 30), "task.completed", "t1"), rec(at(5, 9, 0), "task.started", "t1")],
      NOW,
      [],
    );
    expect(summary.workMs).toBe(30 * MIN);
  });

  it("une session en cours compte jusqu'à maintenant", () => {
    const summary = summariseDay([rec(at(5, 15, 0), "task.started", "t1")], NOW, ["t1"]);
    expect(summary.workMs).toBe(60 * MIN);
  });

  it("un démarrage sans fin ni session en cours (perdu) ne compte pas", () => {
    expect(summariseDay([rec(at(5, 15, 0), "task.started", "t1")], NOW, []).workMs).toBe(0);
  });

  it("le travail commencé hier soir ne compte que depuis minuit", () => {
    const summary = summariseDay(
      [rec(at(4, 23, 30), "task.started", "t1"), rec(at(5, 0, 20), "task.completed", "t1")],
      NOW,
      [],
    );
    expect(summary.workMs).toBe(20 * MIN);
  });

  it("une même tâche refaite compte chaque session", () => {
    const summary = summariseDay(
      [
        rec(at(5, 9, 0), "task.started", "t1"),
        rec(at(5, 9, 10), "task.completed", "t1"),
        rec(at(5, 11, 0), "task.started", "t1"),
        rec(at(5, 11, 5), "task.completed", "t1"),
      ],
      NOW,
      [],
    );
    expect(summary.workMs).toBe(15 * MIN);
  });

  it("les parts somment 100 % (arrondi au plus grand reste) et se classent du plus au moins", () => {
    const summary = summariseDay(
      [
        rec(at(5, 9, 0), "task.started", "t1", "a1"),
        rec(at(5, 9, 10), "task.completed", "t1", "a1"),
        rec(at(5, 9, 0), "task.started", "t2", "a2"),
        rec(at(5, 9, 10), "task.completed", "t2", "a2"),
        rec(at(5, 9, 0), "task.started", "t3", "a3"),
        rec(at(5, 9, 10), "task.completed", "t3", "a3"),
      ],
      NOW,
      [],
    );
    expect(summary.byAgent.map((a) => a.sharePercent).reduce((a, b) => a + b, 0)).toBe(100);
    expect(summary.byAgent.map((a) => a.agentId)).toEqual(["a1", "a2", "a3"]);
  });

  it("une entrée sans agent n'entre pas dans le classement", () => {
    const summary = summariseDay(
      [
        rec(at(5, 9, 0), "task.started", "t1", null),
        rec(at(5, 9, 5), "task.completed", "t1", null),
      ],
      NOW,
      [],
    );
    expect(summary.byAgent).toEqual([]);
  });

  it("agentDay : temps et part d'un agent, null s'il n'a pas travaillé", () => {
    const summary = summariseDay(
      [
        rec(at(5, 9, 0), "task.started", "t1", "a1"),
        rec(at(5, 9, 30), "task.completed", "t1", "a1"),
      ],
      NOW,
      [],
    );
    expect(agentDay(summary, "a1")).toEqual({ workMs: 30 * MIN, sharePercent: 100 });
    expect(agentDay(summary, "a9")).toBeNull();
  });
});
