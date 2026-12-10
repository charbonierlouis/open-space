import { describe, expect, it } from "vitest";
import {
  MIN_INTERVAL_MINUTES,
  scheduleOccurrences,
  validateSchedule,
  type RoutineSchedule,
} from "./routine-schedule";

const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);
const PARIS = "Europe/Paris";

const occurrences = (
  schedule: RoutineSchedule,
  after: number,
  limit: number,
  options: { timeZone?: string; until?: number | null } = {},
) => scheduleOccurrences(schedule, options.timeZone ?? PARIS, after, limit, options.until ?? null);

describe("validateSchedule", () => {
  it("normalise les jours de la semaine (triés, sans doublon)", () => {
    expect(
      validateSchedule({ kind: "weekly", days: [5, 1, 1, 3], time: { hour: 9, minute: 0 } }),
    ).toEqual({
      ok: true,
      value: { kind: "weekly", days: [1, 3, 5], time: { hour: 9, minute: 0 } },
    });
  });

  it("refuse une heure, un jour ou un jour du mois hors bornes", () => {
    const refused = [
      { kind: "daily", time: { hour: 24, minute: 0 } },
      { kind: "daily", time: { hour: 8, minute: 60 } },
      { kind: "daily", time: { hour: 8.5, minute: 0 } },
      { kind: "weekly", days: [], time: { hour: 8, minute: 0 } },
      { kind: "weekly", days: [7], time: { hour: 8, minute: 0 } },
      { kind: "monthly", dayOfMonth: 0, time: { hour: 8, minute: 0 } },
      { kind: "monthly", dayOfMonth: 32, time: { hour: 8, minute: 0 } },
      { kind: "once", at: Number.NaN },
      { kind: "once", at: 1.5 },
    ] as unknown as RoutineSchedule[];
    for (const schedule of refused) {
      expect(validateSchedule(schedule), JSON.stringify(schedule)).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "schedule" },
      });
    }
  });

  it("impose une fréquence minimale de 15 minutes pour une expression cron", () => {
    expect(MIN_INTERVAL_MINUTES).toBe(15);
    expect(validateSchedule({ kind: "cron", expression: "*/15 * * * *" }).ok).toBe(true);
    const tooOften = validateSchedule({ kind: "cron", expression: "*/10 * * * *" });
    expect(tooOften).toMatchObject({ ok: false, error: { code: "invalid", field: "schedule" } });
    if (!tooOften.ok) expect(tooOften.error.message).toContain("15 minutes");
    expect(validateSchedule({ kind: "cron", expression: "* * * * *" }).ok).toBe(false);
  });

  it("refuse une expression cron invalide", () => {
    expect(validateSchedule({ kind: "cron", expression: "pas du cron" }).ok).toBe(false);
  });

  it("normalise l'expression cron (espaces superflus)", () => {
    expect(validateSchedule({ kind: "cron", expression: "  0  8 * *   1 " })).toEqual({
      ok: true,
      value: { kind: "cron", expression: "0 8 * * 1" },
    });
  });
});

describe("scheduleOccurrences : une fois", () => {
  it("une seule échéance, si elle est après `after`", () => {
    const at = utc(2025, 6, 1, 6);
    expect(occurrences({ kind: "once", at }, at - 1, 5)).toEqual([at]);
    expect(occurrences({ kind: "once", at }, at, 5)).toEqual([]);
  });

  it("respecte la date de fin", () => {
    const at = utc(2025, 6, 1, 6);
    expect(occurrences({ kind: "once", at }, 0, 5, { until: at - 1 })).toEqual([]);
    expect(occurrences({ kind: "once", at }, 0, 5, { until: at })).toEqual([at]);
  });
});

describe("scheduleOccurrences : chaque jour et chaque semaine", () => {
  it("chaque jour à 8:00, heure de Paris, y compris à travers le passage à l'heure d'été", () => {
    expect(
      occurrences({ kind: "daily", time: { hour: 8, minute: 0 } }, utc(2025, 3, 28, 12), 4),
    ).toEqual([
      utc(2025, 3, 29, 7), // CET
      utc(2025, 3, 30, 6), // CEST : 8 h locales = 06:00 UTC
      utc(2025, 3, 31, 6),
      utc(2025, 4, 1, 6),
    ]);
  });

  it("chaque lundi à 8:00 : une échéance par semaine", () => {
    const monday = occurrences(
      { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
      utc(2025, 1, 1),
      3,
    );
    expect(monday).toEqual([utc(2025, 1, 6, 7), utc(2025, 1, 13, 7), utc(2025, 1, 20, 7)]);
  });

  it("jours multiples : lundi, mercredi, vendredi à 9:00", () => {
    expect(
      occurrences(
        { kind: "weekly", days: [1, 3, 5], time: { hour: 9, minute: 0 } },
        utc(2025, 1, 6, 8),
        4,
      ),
    ).toEqual([utc(2025, 1, 8, 8), utc(2025, 1, 10, 8), utc(2025, 1, 13, 8), utc(2025, 1, 15, 8)]);
  });

  it("un passage dans la minute exacte de `after` n'est pas répété", () => {
    const first = utc(2025, 1, 6, 7);
    expect(occurrences({ kind: "daily", time: { hour: 8, minute: 0 } }, first, 1)).toEqual([
      utc(2025, 1, 7, 7),
    ]);
  });

  it("s'arrête à la date de fin (incluse)", () => {
    const list = occurrences({ kind: "daily", time: { hour: 8, minute: 0 } }, utc(2025, 1, 1), 10, {
      until: utc(2025, 1, 3, 7),
    });
    expect(list).toEqual([utc(2025, 1, 1, 7), utc(2025, 1, 2, 7), utc(2025, 1, 3, 7)]);
  });

  it("respecte la limite demandée et renvoie [] pour une limite nulle", () => {
    expect(occurrences({ kind: "daily", time: { hour: 8, minute: 0 } }, 0, 0)).toEqual([]);
    expect(occurrences({ kind: "daily", time: { hour: 8, minute: 0 } }, 0, 7)).toHaveLength(7);
  });
});

describe("scheduleOccurrences : changements d'heure", () => {
  it("heure inexistante (2:30 le 2025-03-30 à Paris) : décalée à la première heure valide (3:00)", () => {
    const list = occurrences(
      { kind: "daily", time: { hour: 2, minute: 30 } },
      utc(2025, 3, 29, 12),
      3,
    );
    expect(list).toEqual([
      utc(2025, 3, 30, 1, 0), // 3:00 CEST, l'heure 2:30 n'existant pas
      utc(2025, 3, 31, 0, 30), // 2:30 CEST
      utc(2025, 4, 1, 0, 30),
    ]);
  });

  it("heure qui existe deux fois (2:30 le 2025-10-26 à Paris) : une seule exécution", () => {
    const list = occurrences(
      { kind: "daily", time: { hour: 2, minute: 30 } },
      utc(2025, 10, 25, 12),
      3,
    );
    expect(list).toEqual([
      utc(2025, 10, 26, 0, 30), // première fois (CEST)
      utc(2025, 10, 27, 1, 30), // le lendemain, 2:30 CET : pas de seconde exécution le 26
      utc(2025, 10, 28, 1, 30),
    ]);
  });

  it("depuis la seconde passe de l'heure répétée, la tranche déjà jouée n'est pas rejouée", () => {
    // 2025-10-26 01:45 UTC = 2:45 CET (seconde passe) : 2:30 a déjà eu lieu à 00:30 UTC.
    const list = occurrences(
      { kind: "daily", time: { hour: 2, minute: 30 } },
      utc(2025, 10, 26, 1, 45),
      1,
    );
    expect(list).toEqual([utc(2025, 10, 27, 1, 30)]);
  });

  it("à New York aussi (2025-03-09 : 2:30 n'existe pas)", () => {
    const list = occurrences(
      { kind: "daily", time: { hour: 2, minute: 30 } },
      utc(2025, 3, 8, 12),
      2,
      { timeZone: "America/New_York" },
    );
    expect(list).toEqual([utc(2025, 3, 9, 7, 0), utc(2025, 3, 10, 6, 30)]);
  });

  it("le passage à l'heure d'été n'avance pas deux échéances sur le même instant (cron toutes les 15 minutes)", () => {
    const list = occurrences(
      { kind: "cron", expression: "*/15 1-3 30 3 *" },
      utc(2025, 3, 30, 0, 0),
      20,
    );
    // 1:00, 1:15, 1:30, 1:45 CET (00:00 → 00:45 UTC) puis 2:xx inexistants (→ 3:00), 3:00 (01:00 UTC)…
    expect(list.slice(0, 6)).toEqual([
      utc(2025, 3, 30, 0, 15),
      utc(2025, 3, 30, 0, 30),
      utc(2025, 3, 30, 0, 45),
      utc(2025, 3, 30, 1, 0),
      utc(2025, 3, 30, 1, 15),
      utc(2025, 3, 30, 1, 30),
    ]);
    expect(new Set(list).size).toBe(list.length);
    expect([...list].sort((a, b) => a - b)).toEqual(list);
  });

  it("à la fin de l'heure d'été, l'heure répétée n'est parcourue qu'une fois (cron */30)", () => {
    const list = occurrences(
      { kind: "cron", expression: "*/30 1-4 26 10 *" },
      utc(2025, 10, 25, 22, 0),
      20,
      { until: utc(2025, 10, 27) },
    );
    // 1:00 CEST = 23:00 UTC la veille ; 2:00 → 3:00 CEST jusqu'à 01:00 UTC ; puis 3:00 CET…
    expect(list).toEqual([
      utc(2025, 10, 25, 23, 0),
      utc(2025, 10, 25, 23, 30),
      utc(2025, 10, 26, 0, 0),
      utc(2025, 10, 26, 0, 30),
      utc(2025, 10, 26, 2, 0), // 3:00 CET
      utc(2025, 10, 26, 2, 30),
      utc(2025, 10, 26, 3, 0),
      utc(2025, 10, 26, 3, 30),
    ]);
  });
});

describe("scheduleOccurrences : chaque mois et fins de mois", () => {
  it("le 1er de chaque mois", () => {
    expect(
      occurrences(
        { kind: "monthly", dayOfMonth: 1, time: { hour: 8, minute: 0 } },
        utc(2025, 1, 15),
        3,
      ),
    ).toEqual([utc(2025, 2, 1, 7), utc(2025, 3, 1, 7), utc(2025, 4, 1, 6)]);
  });

  it("le 31 : les mois plus courts s'exécutent leur dernier jour", () => {
    const list = occurrences(
      { kind: "monthly", dayOfMonth: 31, time: { hour: 8, minute: 0 } },
      utc(2025, 1, 1),
      5,
      { timeZone: "UTC" },
    );
    expect(list).toEqual([
      utc(2025, 1, 31, 8),
      utc(2025, 2, 28, 8),
      utc(2025, 3, 31, 8),
      utc(2025, 4, 30, 8),
      utc(2025, 5, 31, 8),
    ]);
  });

  it("le 30 en février d'une année bissextile : le 29", () => {
    const list = occurrences(
      { kind: "monthly", dayOfMonth: 30, time: { hour: 8, minute: 0 } },
      utc(2024, 1, 31, 9),
      2,
      { timeZone: "UTC" },
    );
    expect(list).toEqual([utc(2024, 2, 29, 8), utc(2024, 3, 30, 8)]);
  });

  it("une expression cron « le 31 » saute les mois qui n'ont pas de 31", () => {
    const list = occurrences({ kind: "cron", expression: "0 8 31 * *" }, utc(2025, 1, 1), 3, {
      timeZone: "UTC",
    });
    expect(list).toEqual([utc(2025, 1, 31, 8), utc(2025, 3, 31, 8), utc(2025, 5, 31, 8)]);
  });

  it("le 29 février : jusqu'à la prochaine année bissextile", () => {
    const list = occurrences({ kind: "cron", expression: "0 0 29 2 *" }, utc(2025, 1, 1), 1, {
      timeZone: "UTC",
    });
    expect(list).toEqual([utc(2028, 2, 29, 0)]);
  });
});

describe("scheduleOccurrences : cron", () => {
  it("du lundi au vendredi à 9h15", () => {
    expect(
      occurrences({ kind: "cron", expression: "15 9 * * 1-5" }, utc(2025, 1, 3, 9), 3),
    ).toEqual([utc(2025, 1, 6, 8, 15), utc(2025, 1, 7, 8, 15), utc(2025, 1, 8, 8, 15)]);
  });

  it("une expression qui n'arrive jamais donne une liste vide", () => {
    expect(occurrences({ kind: "cron", expression: "0 0 31 2 *" }, 0, 3)).toEqual([]);
  });
});
