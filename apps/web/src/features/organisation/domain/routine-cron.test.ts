import { describe, expect, it } from "vitest";
import { cronMatchesDate, cronMinGapMinutes, parseCron } from "./routine-cron";

const fields = (expression: string) => {
  const parsed = parseCron(expression);
  if (!parsed.ok) throw new Error(`Expression refusée : ${parsed.error.message}`);
  return parsed.value;
};

describe("parseCron", () => {
  it("lit une expression à cinq champs (minute heure jour mois jour-de-semaine)", () => {
    expect(fields("30 8 * * 1")).toMatchObject({
      minutes: [30],
      hours: [8],
      daysOfWeek: [1],
      daysOfMonth: expect.arrayContaining([1, 15, 31]),
      months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    });
  });

  it("comprend listes, intervalles, pas et noms de jours ou de mois", () => {
    expect(fields("0,30 9-11 * * *")).toMatchObject({ minutes: [0, 30], hours: [9, 10, 11] });
    expect(fields("*/15 * * * *").minutes).toEqual([0, 15, 30, 45]);
    expect(fields("10-20/5 * * * *").minutes).toEqual([10, 15, 20]);
    expect(fields("0 0 * jan,jul mon-fri").months).toEqual([1, 7]);
    expect(fields("0 0 * * mon-fri").daysOfWeek).toEqual([1, 2, 3, 4, 5]);
  });

  it("traite 7 comme dimanche et supprime les doublons", () => {
    expect(fields("0 0 * * 7,0").daysOfWeek).toEqual([0]);
  });

  it("refuse les expressions mal formées avec un message explicite", () => {
    for (const bad of [
      "",
      "* * * *",
      "* * * * * *",
      "60 * * * *",
      "* 24 * * *",
      "* * 0 * *",
      "* * 32 * *",
      "* * * 13 *",
      "* * * * 8",
      "*/0 * * * *",
      "5-1 * * * *",
      "a b c d e",
      "@daily",
      "0 0 L * *",
      "1,,2 * * * *",
      "*/5/2 * * * *",
      `0 0 * * ${"1,".repeat(100)}1`,
    ]) {
      const parsed = parseCron(bad);
      expect(parsed.ok, bad).toBe(false);
      if (!parsed.ok) expect(parsed.error).toMatchObject({ code: "invalid", field: "schedule" });
    }
  });
});

describe("cronMatchesDate", () => {
  it("jour du mois ET jour de la semaine : un seul restreint, l'autre est libre", () => {
    const mondays = fields("0 8 * * 1");
    expect(cronMatchesDate(mondays, { year: 2025, month: 3, day: 31 })).toBe(true); // lundi
    expect(cronMatchesDate(mondays, { year: 2025, month: 4, day: 1 })).toBe(false);
  });

  it("les deux restreints : l'un OU l'autre (comme cron)", () => {
    const either = fields("0 8 1 * 1");
    expect(cronMatchesDate(either, { year: 2025, month: 4, day: 1 })).toBe(true); // le 1er (mardi)
    expect(cronMatchesDate(either, { year: 2025, month: 4, day: 7 })).toBe(true); // lundi
    expect(cronMatchesDate(either, { year: 2025, month: 4, day: 8 })).toBe(false);
  });

  it("filtre le mois ; le 31 n'existe pas dans un mois de 30 jours", () => {
    const thirtyFirst = fields("0 8 31 * *");
    expect(cronMatchesDate(thirtyFirst, { year: 2025, month: 1, day: 31 })).toBe(true);
    expect(cronMatchesDate(thirtyFirst, { year: 2025, month: 4, day: 30 })).toBe(false);
    expect(cronMatchesDate(fields("0 8 * 6 *"), { year: 2025, month: 7, day: 1 })).toBe(false);
  });
});

describe("cronMinGapMinutes", () => {
  it("donne l'écart minimal entre deux passages d'une même journée", () => {
    expect(cronMinGapMinutes(fields("*/15 * * * *"))).toBe(15);
    expect(cronMinGapMinutes(fields("* * * * *"))).toBe(1);
    expect(cronMinGapMinutes(fields("0 * * * *"))).toBe(60);
    expect(cronMinGapMinutes(fields("0 8,9 * * *"))).toBe(60);
  });

  it("un seul passage par jour : une journée", () => {
    expect(cronMinGapMinutes(fields("0 8 * * 1"))).toBe(24 * 60);
  });
});
