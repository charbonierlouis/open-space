import { describe, expect, it } from "vitest";
import {
  DAY_LIGHTING,
  isNoticeableChange,
  lightingAt,
  MIN_AMBIENT_INTENSITY,
  MIN_SUN_INTENSITY,
  type DayLighting,
} from "./day-lighting";

/** Instant local (le fuseau de la machine) : les tests ne dépendent pas du fuseau. */
const at = (hours: number, minutes = 0, day = 15) =>
  new Date(2026, 5, day, hours, minutes, 0, 0).getTime();

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

describe("lightingAt", () => {
  it("plein jour de 9 h à 18 h moins une heure : la lumière actuelle de la scène", () => {
    expect(lightingAt(at(12))).toEqual(DAY_LIGHTING);
    expect(lightingAt(at(9))).toEqual(DAY_LIGHTING);
    expect(lightingAt(at(16))).toEqual(DAY_LIGHTING);
  });

  it("matin doux avant 9 h : moins de soleil qu'en plein jour", () => {
    const morning = lightingAt(at(8, 59));
    expect(morning.sunIntensity).toBeLessThan(DAY_LIGHTING.sunIntensity);
    expect(morning.sunIntensity).toBeGreaterThan(lightingAt(at(7)).sunIntensity);
  });

  it("fin de journée chaude vers 18 h : soleil plus orangé que blanc", () => {
    const evening = lightingAt(at(18));
    const [dayR, , dayB] = [1, 3, 5].map((i) =>
      parseInt(DAY_LIGHTING.sunColor.slice(i, i + 2), 16),
    );
    const [r, , b] = [1, 3, 5].map((i) => parseInt(evening.sunColor.slice(i, i + 2), 16));
    expect(r! - b!).toBeGreaterThan(dayR! - dayB!);
  });

  it("le soir et la nuit sont tamisés, mais plus clairs que le plancher", () => {
    const night = lightingAt(at(23));
    expect(night.sunIntensity).toBeLessThan(DAY_LIGHTING.sunIntensity);
    expect(night.ambientIntensity).toBeLessThan(DAY_LIGHTING.ambientIntensity);
    expect(luminance(night.background)).toBeLessThan(luminance(DAY_LIGHTING.background));
  });

  it("minuit et 0 h 00 du lendemain : même lumière, la nuit se boucle sans saut", () => {
    expect(lightingAt(at(0, 0, 16))).toEqual(lightingAt(at(24, 0, 15)));
    expect(isNoticeableChange(lightingAt(at(23, 59)), lightingAt(at(0, 0, 16)))).toBe(false);
  });

  it("plancher de lisibilité : jamais sous l'intensité minimale, à aucune minute de la journée", () => {
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      const lighting = lightingAt(at(0, minute));
      expect(lighting.ambientIntensity).toBeGreaterThanOrEqual(MIN_AMBIENT_INTENSITY);
      expect(lighting.sunIntensity).toBeGreaterThanOrEqual(MIN_SUN_INTENSITY);
      // Le fond ne devient jamais noir : les contours des pièces restent distincts.
      expect(luminance(lighting.background)).toBeGreaterThan(0.015);
    }
  });

  it("transitions continues : d'une minute à la suivante, rien ne saute", () => {
    let previous = lightingAt(at(0, 0));
    for (let minute = 1; minute <= 24 * 60; minute += 1) {
      const next = lightingAt(at(0, minute));
      expect(Math.abs(next.sunIntensity - previous.sunIntensity)).toBeLessThan(0.05);
      expect(Math.abs(next.ambientIntensity - previous.ambientIntensity)).toBeLessThan(0.05);
      expect(Math.abs(luminance(next.background) - luminance(previous.background))).toBeLessThan(
        0.01,
      );
      previous = next;
    }
  });

  it("couleurs au format #rrggbb", () => {
    for (const hour of [0, 6, 8, 12, 18, 20, 23]) {
      const lighting = lightingAt(at(hour, 30));
      for (const color of [
        lighting.sunColor,
        lighting.skyColor,
        lighting.groundColor,
        lighting.background,
      ]) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it("dépend de l'heure locale, pas de la date : même lumière un autre jour", () => {
    expect(lightingAt(at(19, 20, 1))).toEqual(lightingAt(at(19, 20, 28)));
  });

  it("changement d'heure : la courbe suit l'horloge murale, sans saut pour la minute écoulée", () => {
    // Le 29 mars 2026 (Europe/Paris), 2 h devient 3 h : les deux instants voisins restent proches.
    const before = lightingAt(new Date(2026, 2, 29, 1, 59).getTime());
    const after = lightingAt(new Date(2026, 2, 29, 3, 0).getTime());
    expect(isNoticeableChange(before, after)).toBe(false);
    // Le 25 octobre, 3 h redevient 2 h : une heure de nuit dupliquée, même lumière nocturne.
    const first = lightingAt(new Date(2026, 9, 25, 2, 30).getTime());
    const second = lightingAt(new Date(2026, 9, 25, 2, 30).getTime() + 3_600_000);
    expect(isNoticeableChange(first, second)).toBe(false);
  });
});

describe("isNoticeableChange", () => {
  it("une minute de matin ne se voit pas, mais une heure oui", () => {
    expect(isNoticeableChange(lightingAt(at(7, 0)), lightingAt(at(7, 1)))).toBe(false);
    expect(isNoticeableChange(lightingAt(at(7, 0)), lightingAt(at(8, 0)))).toBe(true);
  });

  it("une lumière identique n'est jamais un changement", () => {
    expect(isNoticeableChange(DAY_LIGHTING, { ...DAY_LIGHTING })).toBe(false);
  });

  it("une couleur qui change sensiblement est un changement", () => {
    const warm: DayLighting = { ...DAY_LIGHTING, sunColor: "#ff8040" };
    expect(isNoticeableChange(DAY_LIGHTING, warm)).toBe(true);
  });
});
