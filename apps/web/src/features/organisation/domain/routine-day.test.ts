import { describe, expect, it } from "vitest";
import { endOfLocalDay } from "./routine-day";

describe("endOfLocalDay : dernière minute d'un jour, dans un fuseau", () => {
  it("donne 23:59 heure murale (Paris l'hiver : 22:59 UTC)", () => {
    expect(endOfLocalDay({ year: 2026, month: 12, day: 31 }, "Europe/Paris")).toBe(
      Date.UTC(2026, 11, 31, 22, 59),
    );
  });

  it("suit le décalage d'été (Paris l'été : 21:59 UTC)", () => {
    expect(endOfLocalDay({ year: 2027, month: 6, day: 30 }, "Europe/Paris")).toBe(
      Date.UTC(2027, 5, 30, 21, 59),
    );
  });

  it("le jour du changement d'heure, 23:59 existe : heure d'été (21:59 UTC)", () => {
    expect(endOfLocalDay({ year: 2027, month: 3, day: 28 }, "Europe/Paris")).toBe(
      Date.UTC(2027, 2, 28, 21, 59),
    );
  });

  it("lit la date dans le fuseau donné", () => {
    expect(endOfLocalDay({ year: 2026, month: 12, day: 31 }, "America/New_York")).toBe(
      Date.UTC(2027, 0, 1, 4, 59),
    );
  });
});
