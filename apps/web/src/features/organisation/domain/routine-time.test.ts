import { describe, expect, it } from "vitest";
import {
  addDays,
  canonicalTimeZone,
  daysInMonth,
  isValidTimeZone,
  resolveLocal,
  weekdayOf,
  zonedParts,
} from "./routine-time";

const utc = (y: number, m: number, d: number, h = 0, mi = 0) => Date.UTC(y, m - 1, d, h, mi);

describe("isValidTimeZone", () => {
  it("accepte les fuseaux IANA et refuse le reste", () => {
    expect(isValidTimeZone("Europe/Paris")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone("Europe/Paris; DROP TABLE")).toBe(false);
    expect(isValidTimeZone("+02:00")).toBe(false);
    expect(isValidTimeZone("x".repeat(500))).toBe(false);
  });
});

describe("calendrier", () => {
  it("connaît la longueur des mois (années bissextiles comprises)", () => {
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2025, 4)).toBe(30);
    expect(daysInMonth(2025, 12)).toBe(31);
  });

  it("calcule le jour de la semaine (0 = dimanche) et ajoute des jours", () => {
    expect(weekdayOf({ year: 2025, month: 3, day: 30 })).toBe(0);
    expect(weekdayOf({ year: 2025, month: 3, day: 31 })).toBe(1);
    expect(addDays({ year: 2025, month: 12, day: 31 }, 1)).toEqual({
      year: 2026,
      month: 1,
      day: 1,
    });
    expect(addDays({ year: 2025, month: 3, day: 1 }, -1)).toEqual({
      year: 2025,
      month: 2,
      day: 28,
    });
  });
});

describe("zonedParts", () => {
  it("donne l'heure murale du fuseau, en hiver et en été", () => {
    expect(zonedParts(utc(2025, 1, 15, 7, 0), "Europe/Paris")).toEqual({
      year: 2025,
      month: 1,
      day: 15,
      hour: 8,
      minute: 0,
      weekday: 3,
    });
    expect(zonedParts(utc(2025, 7, 15, 6, 0), "Europe/Paris")).toMatchObject({ hour: 8 });
  });

  it("gère minuit (jamais « 24 h ») et les fuseaux à décalage non entier", () => {
    expect(zonedParts(utc(2025, 1, 14, 23, 0), "Europe/Paris")).toMatchObject({
      day: 15,
      hour: 0,
    });
    expect(zonedParts(utc(2025, 1, 15, 0, 0), "Asia/Kolkata")).toMatchObject({
      hour: 5,
      minute: 30,
    });
  });
});

describe("resolveLocal : heure murale → instant", () => {
  const paris = (day: { year: number; month: number; day: number }, h: number, m = 0) =>
    resolveLocal(day, h * 60 + m, "Europe/Paris");

  it("cas ordinaire : applique le décalage du fuseau", () => {
    expect(paris({ year: 2025, month: 1, day: 15 }, 8)).toBe(utc(2025, 1, 15, 7));
    expect(paris({ year: 2025, month: 7, day: 15 }, 8)).toBe(utc(2025, 7, 15, 6));
  });

  it("heure inexistante (passage à l'heure d'été) : première heure valide, soit 3 h", () => {
    // 2025-03-30 : à 2 h, les horloges avancent à 3 h (01:00 UTC).
    expect(paris({ year: 2025, month: 3, day: 30 }, 2, 30)).toBe(utc(2025, 3, 30, 1, 0));
    expect(paris({ year: 2025, month: 3, day: 30 }, 2, 0)).toBe(utc(2025, 3, 30, 1, 0));
    expect(paris({ year: 2025, month: 3, day: 30 }, 3, 0)).toBe(utc(2025, 3, 30, 1, 0));
    expect(paris({ year: 2025, month: 3, day: 30 }, 3, 30)).toBe(utc(2025, 3, 30, 1, 30));
  });

  it("heure qui existe deux fois (retour à l'heure d'hiver) : la première occurrence", () => {
    // 2025-10-26 : à 3 h, les horloges reculent à 2 h (01:00 UTC). 2 h 30 a lieu à 00:30 puis 01:30 UTC.
    expect(paris({ year: 2025, month: 10, day: 26 }, 2, 30)).toBe(utc(2025, 10, 26, 0, 30));
  });

  it("fonctionne dans l'hémisphère sud et à New York", () => {
    // Sydney : l'heure d'été commence le 2025-10-05 à 2 h (16:00 UTC la veille).
    expect(resolveLocal({ year: 2025, month: 10, day: 5 }, 150, "Australia/Sydney")).toBe(
      utc(2025, 10, 4, 16, 0),
    );
    // New York : 2025-03-09, 2 h → 3 h (07:00 UTC).
    expect(resolveLocal({ year: 2025, month: 3, day: 9 }, 150, "America/New_York")).toBe(
      utc(2025, 3, 9, 7, 0),
    );
    expect(resolveLocal({ year: 2025, month: 3, day: 9 }, 8 * 60, "America/New_York")).toBe(
      utc(2025, 3, 9, 12, 0),
    );
  });
});

describe("canonicalTimeZone", () => {
  it("renvoie le nom canonique du fuseau, quelle que soit la casse saisie", () => {
    expect(canonicalTimeZone("europe/paris")).toBe("Europe/Paris");
    expect(canonicalTimeZone("EUROPE/PARIS")).toBe("Europe/Paris");
    expect(canonicalTimeZone("Europe/Paris")).toBe("Europe/Paris");
    expect(canonicalTimeZone("utc")).toBe("UTC");
  });

  it("renvoie null pour un fuseau inconnu ou mal formé", () => {
    expect(canonicalTimeZone("Mars/Olympus_Mons")).toBeNull();
    expect(canonicalTimeZone("")).toBeNull();
    expect(canonicalTimeZone("Europe/Paris; DROP TABLE")).toBeNull();
  });
});
