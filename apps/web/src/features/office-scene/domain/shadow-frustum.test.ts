import { describe, expect, it } from "vitest";
import type { Footprint } from "./floor-plan";
import { computeShadowFrustum } from "./shadow-frustum";

const centered = (width: number, depth: number): Footprint => ({
  minX: -width / 2,
  maxX: width / 2,
  minZ: -depth / 2,
  maxZ: depth / 2,
});

/** Profondeur d'un point du sol dans le repère de la lumière (sens de visée vers l'origine). */
function depthOf(light: [number, number, number], point: [number, number, number]): number {
  const length = Math.hypot(...light);
  const direction = light.map((v) => -v / length);
  return [0, 1, 2].reduce((sum, i) => sum + (point[i]! - light[i]!) * direction[i]!, 0);
}

describe("computeShadowFrustum", () => {
  it("couvre tout l'étage : demi-côté ≥ demi-diagonale de l'emprise", () => {
    const frustum = computeShadowFrustum(centered(40, 30));
    expect(frustum.halfSize).toBeGreaterThanOrEqual(Math.hypot(20, 15));
  });

  it("grandit avec l'étage (4+ bureaux) sans jamais rétrécir sous celui d'un seul bureau", () => {
    const one = computeShadowFrustum(centered(12, 10));
    const many = computeShadowFrustum(centered(45, 40));
    expect(many.halfSize).toBeGreaterThan(one.halfSize);
    expect(many.far).toBeGreaterThan(one.far);
  });

  it("éloigne la lumière pour que tout point de l'emprise reste entre le plan proche et le plan lointain", () => {
    for (const [w, d] of [
      [12, 10],
      [45, 40],
      [90, 20],
    ] as const) {
      const frustum = computeShadowFrustum(centered(w, d));
      for (const x of [-w / 2, w / 2]) {
        for (const z of [-d / 2, d / 2]) {
          const depth = depthOf(frustum.position, [x, 0, z]);
          expect(depth).toBeGreaterThan(frustum.near);
          expect(depth).toBeLessThan(frustum.far);
        }
      }
    }
  });

  it("garde la direction de la lumière (même diagonale, du côté avant-droit et en hauteur)", () => {
    const [x, y, z] = computeShadowFrustum(centered(45, 40)).position;
    expect(x / y).toBeCloseTo(10 / 16, 5);
    expect(z / y).toBeCloseTo(8 / 16, 5);
  });
});
