import { describe, expect, it } from "vitest";
import { approach } from "./camera-transition";

describe("approach (transition de caméra)", () => {
  it("ne bouge pas sans temps écoulé", () => {
    expect(approach(0, 10, 0)).toBe(0);
  });

  it("se rapproche de l'objectif sans le dépasser", () => {
    const next = approach(0, 10, 0.016);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(10);
    expect(approach(10, 0, 0.016)).toBeLessThan(10);
  });

  it("converge et se cale exactement sur l'objectif", () => {
    let value = 0;
    for (let i = 0; i < 120; i += 1) value = approach(value, 10, 1 / 60);
    expect(value).toBe(10);
  });

  it("est indépendante de la cadence d'images", () => {
    let fine = 0;
    for (let i = 0; i < 30; i += 1) fine = approach(fine, 10, 1 / 60);
    const coarse = approach(approach(0, 10, 1 / 4), 10, 1 / 4);
    expect(fine).toBeCloseTo(coarse, 5);
  });

  it("reste sur l'objectif quand on y est", () => {
    expect(approach(5, 5, 0.5)).toBe(5);
  });
});
