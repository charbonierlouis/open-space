import { describe, expect, it } from "vitest";
import {
  shortRunLabel,
  timeZoneLabel,
  timeZoneOptions,
  runLabel,
  wallClock,
} from "./routine-format";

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

describe("shortRunLabel : la date courte d'un tableau", () => {
  it("« Lun. 30 nov., 8:00 »", () => {
    expect(shortRunLabel(Date.UTC(2026, 10, 30, 7, 0), "Europe/Paris")).toBe("Lun. 30 nov., 8:00");
    expect(shortRunLabel(Date.UTC(2026, 11, 1, 6, 0), "Europe/Paris")).toBe("Mar. 1er déc., 7:00");
  });
});

describe("timeZoneLabel : un fuseau lisible", () => {
  const winter = Date.UTC(2026, 11, 10, 10, 0);
  const summer = Date.UTC(2026, 6, 10, 10, 0);

  it("« Paris (UTC+1) » l'hiver, « Paris (UTC+2) » l'été", () => {
    expect(timeZoneLabel("Europe/Paris", winter)).toBe("Paris (UTC+1)");
    expect(timeZoneLabel("Europe/Paris", summer)).toBe("Paris (UTC+2)");
  });

  it("espaces pour les underscores, minutes pour les demi-heures, UTC sans décalage", () => {
    expect(timeZoneLabel("America/New_York", winter)).toBe("New York (UTC-5)");
    expect(timeZoneLabel("Asia/Kolkata", winter)).toBe("Kolkata (UTC+5:30)");
    expect(timeZoneLabel("UTC", winter)).toBe("UTC");
  });
});

describe("timeZoneOptions : la liste du réglage", () => {
  const now = Date.UTC(2026, 11, 10, 10, 0);

  it("libellé lisible, valeur identifiant IANA, triée par libellé", () => {
    const options = timeZoneOptions(["Europe/Paris", "America/New_York"], "Europe/Paris", now);
    expect(options).toEqual([
      { value: "America/New_York", label: "New York (UTC-5)" },
      { value: "Europe/Paris", label: "Paris (UTC+1)" },
    ]);
  });

  it("garde le fuseau actuel même s'il n'est pas dans la liste de la plateforme", () => {
    const options = timeZoneOptions(["Europe/Paris"], "UTC", now);
    expect(options.map((o) => o.value)).toContain("UTC");
  });
});
