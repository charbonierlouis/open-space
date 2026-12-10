import { describe, expect, it } from "vitest";
import {
  COST_ALERT_RUNS_PER_WEEK,
  approximateTimeLabel,
  estimateRunsPerWeek,
  isCostly,
  summarizeSchedule,
} from "./routine-summary";
import type { RoutineSchedule } from "./routine-schedule";

const time = (hour: number, minute = 0) => ({ hour, minute });
const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
const PARIS = "Europe/Paris";

describe("summarizeSchedule", () => {
  it("chaque jour", () => {
    expect(summarizeSchedule({ kind: "daily", time: time(8) }, PARIS)).toBe("Chaque jour à 8:00");
  });

  it("un seul jour de la semaine", () => {
    expect(summarizeSchedule({ kind: "weekly", days: [1], time: time(8) }, PARIS)).toBe(
      "Chaque lundi à 8:00",
    );
    expect(summarizeSchedule({ kind: "weekly", days: [0], time: time(18, 5) }, PARIS)).toBe(
      "Chaque dimanche à 18:05",
    );
  });

  it("plusieurs jours, du lundi au dimanche", () => {
    expect(summarizeSchedule({ kind: "weekly", days: [5, 3, 1], time: time(9) }, PARIS)).toBe(
      "Lun., mer., ven. à 9:00",
    );
    expect(summarizeSchedule({ kind: "weekly", days: [0, 6], time: time(10, 30) }, PARIS)).toBe(
      "Sam., dim. à 10:30",
    );
  });

  it("tous les jours de la semaine : chaque jour", () => {
    expect(
      summarizeSchedule({ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: time(8) }, PARIS),
    ).toBe("Chaque jour à 8:00");
  });

  it("chaque mois", () => {
    expect(summarizeSchedule({ kind: "monthly", dayOfMonth: 1, time: time(8) }, PARIS)).toBe(
      "Le 1er de chaque mois à 8:00",
    );
    expect(summarizeSchedule({ kind: "monthly", dayOfMonth: 15, time: time(8) }, PARIS)).toBe(
      "Le 15 de chaque mois à 8:00",
    );
  });

  it("le 29, 30 et 31 : le dernier jour des mois plus courts", () => {
    expect(summarizeSchedule({ kind: "monthly", dayOfMonth: 31, time: time(8) }, PARIS)).toBe(
      "Le 31 de chaque mois (ou le dernier jour) à 8:00",
    );
  });

  it("une fois : date et heure du fuseau de la routine", () => {
    expect(summarizeSchedule({ kind: "once", at: utc(2026, 1, 5, 7, 0) }, PARIS)).toBe(
      "Le 5 janvier 2026 à 8:00",
    );
    expect(summarizeSchedule({ kind: "once", at: utc(2026, 7, 1, 6, 30) }, PARIS)).toBe(
      "Le 1er juillet 2026 à 8:30",
    );
  });

  it("cron : l'expression telle quelle", () => {
    expect(summarizeSchedule({ kind: "cron", expression: "0 8 * * 1-5" }, PARIS)).toBe(
      "Expression cron : 0 8 * * 1-5",
    );
  });
});

describe("approximateTimeLabel", () => {
  it("« vers 8:00 » pour un planning à heure fixe, rien pour le cron", () => {
    expect(approximateTimeLabel({ kind: "daily", time: time(8) }, PARIS)).toBe("vers 8:00");
    expect(approximateTimeLabel({ kind: "monthly", dayOfMonth: 3, time: time(7, 5) }, PARIS)).toBe(
      "vers 7:05",
    );
    expect(approximateTimeLabel({ kind: "once", at: utc(2026, 1, 5, 7) }, PARIS)).toBe("vers 8:00");
    expect(approximateTimeLabel({ kind: "cron", expression: "0 8 * * *" }, PARIS)).toBeNull();
  });
});

describe("estimateRunsPerWeek", () => {
  const FROM = utc(2025, 1, 1);
  const estimate = (schedule: RoutineSchedule, timeZone = PARIS) =>
    estimateRunsPerWeek(schedule, timeZone, FROM);

  it("chaque jour : 7 ; chaque lundi : 1 ; lundi, mercredi, vendredi : 3", () => {
    expect(estimate({ kind: "daily", time: time(8) })).toBe(7);
    expect(estimate({ kind: "weekly", days: [1], time: time(8) })).toBe(1);
    expect(estimate({ kind: "weekly", days: [1, 3, 5], time: time(8) })).toBe(3);
  });

  it("chaque mois : environ 0,25 par semaine", () => {
    expect(estimate({ kind: "monthly", dayOfMonth: 1, time: time(8) })).toBe(0.25);
  });

  it("toutes les 15 minutes : 672 par semaine", () => {
    expect(estimate({ kind: "cron", expression: "*/15 * * * *" })).toBe(672);
  });

  it("une seule exécution : 0 (pas de récurrence)", () => {
    expect(estimate({ kind: "once", at: utc(2025, 2, 1) })).toBe(0);
  });
});

describe("isCostly", () => {
  it("alerte au-delà d'une exécution par heure (168 par semaine)", () => {
    expect(COST_ALERT_RUNS_PER_WEEK).toBe(168);
    expect(isCostly(168)).toBe(false);
    expect(isCostly(168.5)).toBe(true);
    expect(isCostly(672)).toBe(true);
    expect(isCostly(7)).toBe(false);
  });
});
