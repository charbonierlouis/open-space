import { describe, expect, it } from "vitest";
import { placePopover } from "./popover-placement";

const viewport = { width: 1280, height: 800 };
const size = { width: 280, height: 240 };

describe("placePopover : où poser un panneau flottant près de son point d'ancrage", () => {
  it("sous le point d'ancrage, aligné à gauche, avec un petit écart", () => {
    expect(placePopover({ anchor: { left: 100, top: 200, bottom: 230 }, size, viewport })).toEqual({
      left: 100,
      top: 236,
    });
  });

  it("au-dessus quand le bas manque de place et que le haut en a davantage", () => {
    expect(placePopover({ anchor: { left: 100, top: 700, bottom: 730 }, size, viewport })).toEqual({
      left: 100,
      top: 454,
    });
  });

  it("reste sous le point quand le haut en a encore moins (le panneau est ramené dans l'écran)", () => {
    const placed = placePopover({
      anchor: { left: 100, top: 100, bottom: 130 },
      size: { width: 280, height: 700 },
      viewport,
    });
    expect(placed.top).toBeGreaterThanOrEqual(8);
    expect(placed.top + 700).toBeLessThanOrEqual(800 - 8);
  });

  it("ramène le panneau dans l'écran à droite", () => {
    expect(
      placePopover({ anchor: { left: 1200, top: 100, bottom: 130 }, size, viewport }).left,
    ).toBe(1280 - 280 - 8);
  });

  it("ne dépasse jamais à gauche ; un écran trop étroit colle le panneau à la marge", () => {
    expect(
      placePopover({ anchor: { left: -50, top: 100, bottom: 130 }, size, viewport }).left,
    ).toBe(8);
    expect(
      placePopover({
        anchor: { left: 50, top: 100, bottom: 130 },
        size,
        viewport: { width: 250, height: 800 },
      }).left,
    ).toBe(8);
  });

  it("un point de dépôt (sans hauteur) place le panneau juste dessous", () => {
    expect(placePopover({ anchor: { left: 400, top: 300, bottom: 300 }, size, viewport })).toEqual({
      left: 400,
      top: 306,
    });
  });
});
