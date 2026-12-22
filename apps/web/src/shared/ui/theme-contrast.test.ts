import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Contrastes WCAG 2.2 AA de la palette « Nuit néon », lue dans la feuille de style réelle.
const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

function token(name: string): string {
  const match = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6});`, "i").exec(css);
  if (!match?.[1]) throw new Error(`Couleur absente : --color-${name}`);
  return match[1];
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: string, second: string): number {
  const [light = 0, dark = 0] = [luminance(token(first)), luminance(token(second))].sort(
    (a, b) => b - a,
  );
  return (light + 0.05) / (dark + 0.05);
}

describe("palette « Nuit néon »", () => {
  const backgrounds = ["night", "surface", "surface2"];

  it.each(["ink", "muted", "accent", "danger", "success", "warning"])(
    "le texte %s reste lisible sur tous les fonds (4,5:1)",
    (text) => {
      for (const background of backgrounds) {
        expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it.each([
    ["on-accent", "accent"],
    ["on-accent", "accent-hover"],
    ["on-accent", "success"],
    ["on-danger", "danger"],
    ["on-warning", "warning"],
  ])("le texte %s reste lisible sur l'aplat %s (4,5:1)", (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it("le contour des champs se distingue des fonds (3:1)", () => {
    for (const background of ["night", "surface"]) {
      expect(contrast("line-strong", background)).toBeGreaterThanOrEqual(3);
    }
  });
});
