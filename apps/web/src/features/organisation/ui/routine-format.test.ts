import { describe, expect, it } from "vitest";
import { runLabel, wallClock } from "./routine-format";

const PARIS = "Europe/Paris";

describe("wallClock : l'heure d'une routine", () => {
  it("écrit l'heure sans zéro initial et les minutes sur deux chiffres", () => {
    expect(wallClock({ hour: 8, minute: 0 })).toBe("8:00");
    expect(wallClock({ hour: 18, minute: 5 })).toBe("18:05");
    expect(wallClock({ hour: 0, minute: 30 })).toBe("0:30");
  });
});

describe("runLabel : une exécution, dans le fuseau de la routine", () => {
  const now = Date.UTC(2026, 11, 10, 10, 0); // jeudi 10 décembre 2026

  it("dit le jour de la semaine, la date et l'heure murale", () => {
    // Lundi 14 décembre 2026, 8:00 à Paris (UTC+1) = 7:00 UTC.
    expect(runLabel(Date.UTC(2026, 11, 14, 7, 0), PARIS, now)).toBe("lundi 14 décembre à 8:00");
  });

  it("lit l'heure dans le fuseau, pas celui de la machine", () => {
    // Même instant à New York (UTC-5) : 2:00 le lundi.
    expect(runLabel(Date.UTC(2026, 11, 14, 7, 0), "America/New_York", now)).toBe(
      "lundi 14 décembre à 2:00",
    );
  });

  it("dit « 1er » pour le premier du mois", () => {
    expect(runLabel(Date.UTC(2027, 0, 1, 8, 0), PARIS, now)).toBe(
      "vendredi 1er janvier 2027 à 9:00",
    );
  });

  it("ajoute l'année quand ce n'est pas l'année en cours", () => {
    expect(runLabel(Date.UTC(2027, 5, 7, 6, 0), PARIS, now)).toBe("lundi 7 juin 2027 à 8:00");
    expect(runLabel(Date.UTC(2026, 11, 28, 6, 0), PARIS, now)).toBe("lundi 28 décembre à 7:00");
  });
});
