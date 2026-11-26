import { describe, expect, it } from "vitest";
import {
  LABEL_SCREEN_HEIGHT_PX,
  MAX_LABEL_LENGTH,
  roomLabelElevation,
  roomLabelHeight,
  roomLabelText,
  roomTitle,
} from "./room-label";

describe("roomLabelText", () => {
  it("garde un nom court tel quel, sans espaces superflus", () => {
    expect(roomLabelText("  Marketing ")).toBe("Marketing");
  });

  it("coupe un nom trop long avec une ellipse, sans dépasser MAX_LABEL_LENGTH", () => {
    const text = roomLabelText("x".repeat(100));
    expect([...text]).toHaveLength(MAX_LABEL_LENGTH);
    expect(text.endsWith("…")).toBe(true);
  });

  it("ne coupe pas un caractère composé de deux unités UTF-16 (emoji)", () => {
    const text = roomLabelText("🚀".repeat(100));
    expect([...text].slice(0, -1).every((c) => c === "🚀")).toBe(true);
  });
});

describe("roomLabelHeight (taille à l'écran constante)", () => {
  it("garde la même hauteur en pixels quel que soit le zoom", () => {
    for (const zoom of [8, 50, 160]) {
      expect(roomLabelHeight(zoom) * zoom).toBeCloseTo(LABEL_SCREEN_HEIGHT_PX, 6);
    }
  });

  it("reste lisible mais modeste en pixels", () => {
    expect(LABEL_SCREEN_HEIGHT_PX).toBeGreaterThanOrEqual(20);
    expect(LABEL_SCREEN_HEIGHT_PX).toBeLessThanOrEqual(40);
  });

  it("ne divise pas par zéro avec un zoom nul ou négatif", () => {
    expect(Number.isFinite(roomLabelHeight(0))).toBe(true);
    expect(Number.isFinite(roomLabelHeight(-3))).toBe(true);
  });
});

describe("roomLabelElevation (au-dessus des murs)", () => {
  it("place l'étiquette strictement au-dessus du haut du mur", () => {
    expect(roomLabelElevation(2.8)).toBeGreaterThan(2.8);
    expect(roomLabelElevation(0)).toBeGreaterThan(0);
  });
});

describe("roomTitle (« Nom · n/m »)", () => {
  it("ajoute les postes occupés sur le total", () => {
    expect(roomTitle("Studio Web", 2, 6)).toBe("Studio Web · 2/6");
    expect(roomTitle("  Marketing ", 0, 3)).toBe("Marketing · 0/3");
  });

  it("coupe le nom, jamais le décompte", () => {
    const title = roomTitle("x".repeat(100), 3, 6);
    expect(title.endsWith("… · 3/6")).toBe(true);
    expect([...title.split(" · ")[0]!]).toHaveLength(MAX_LABEL_LENGTH);
  });
});
