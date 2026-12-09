import { describe, expect, it } from "vitest";
import { ceoScreenCaption, ceoScreenDigits, MAX_SCREEN_COUNT } from "./ceo-screen";

describe("écran mural du bureau du CEO : tâches réparties aujourd'hui", () => {
  it("légende au singulier, au pluriel, et à zéro", () => {
    expect(ceoScreenCaption(0)).toBe("Aucune tâche répartie aujourd'hui");
    expect(ceoScreenCaption(1)).toBe("1 tâche répartie aujourd'hui");
    expect(ceoScreenCaption(7)).toBe("7 tâches réparties aujourd'hui");
  });

  it("une valeur invalide compte pour zéro, une valeur énorme est plafonnée", () => {
    expect(ceoScreenCaption(Number.NaN)).toBe("Aucune tâche répartie aujourd'hui");
    expect(ceoScreenCaption(-3)).toBe("Aucune tâche répartie aujourd'hui");
    expect(ceoScreenCaption(1234)).toBe(`${MAX_SCREEN_COUNT}+ tâches réparties aujourd'hui`);
  });

  it("chiffres à segments : 0 en allume six, 8 en allume sept, 1 en allume deux", () => {
    expect(ceoScreenDigits(0)).toHaveLength(6);
    expect(ceoScreenDigits(8)).toHaveLength(7);
    expect(ceoScreenDigits(1)).toHaveLength(2);
  });

  it("deux chiffres pour 12 (1 puis 2), tous dans l'écran et côte à côte", () => {
    const segments = ceoScreenDigits(12);
    expect(segments).toHaveLength(2 + 5);
    for (const s of segments) {
      expect(Math.abs(s.x) + s.w / 2).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(s.y) + s.h / 2).toBeLessThanOrEqual(0.5 + 1e-9);
    }
    const xs = segments.map((s) => s.x);
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(Math.max(...xs)).toBeGreaterThan(0);
  });

  it("un chiffre seul est centré", () => {
    const xs = ceoScreenDigits(8).map((s) => s.x);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(0);
  });

  it("plafonné à 99 : même rendu que 99", () => {
    expect(ceoScreenDigits(500)).toEqual(ceoScreenDigits(99));
  });
});
