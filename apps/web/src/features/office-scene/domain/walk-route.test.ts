import { describe, expect, it } from "vitest";
import type { Footprint } from "./building-grid";
import {
  BODY_RADIUS,
  createPath,
  findRoute,
  headingAt,
  pointAt,
  turnTowards,
} from "./walk-route";

const BOUNDS: Footprint = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
const box = (minX: number, maxX: number, minZ: number, maxZ: number): Footprint => ({
  minX,
  maxX,
  minZ,
  maxZ,
});

/** Le tracé garde l'écart d'un corps avec chaque obstacle, vérifié pas à pas. */
function expectClear(points: readonly { x: number; z: number }[], obstacles: readonly Footprint[]) {
  const path = createPath(points);
  for (let s = 0; s <= path.length; s += 0.05) {
    const { x, z } = pointAt(path, s);
    for (const o of obstacles) {
      const dx = Math.max(o.minX - x, 0, x - o.maxX);
      const dz = Math.max(o.minZ - z, 0, z - o.maxZ);
      expect(Math.max(dx, dz)).toBeGreaterThanOrEqual(BODY_RADIUS - 1e-6);
    }
  }
}

describe("findRoute : trajet le plus court par des couloirs droits, sans traverser d'obstacle", () => {
  it("rien en travers : un seul coude", () => {
    const route = findRoute({ x: -3, z: -3 }, { x: 3, z: 2 }, [], BOUNDS)!;
    expect(createPath(route).length).toBeCloseTo(11);
    expect(route.length).toBeLessThanOrEqual(3);
  });

  it("contourne un obstacle, du côté le plus court", () => {
    const wall = box(-0.5, 0.5, -4, 1);
    const route = findRoute({ x: -3, z: 0 }, { x: 3, z: 0 }, [wall], BOUNDS)!;
    expectClear(route, [wall]);
    expect(createPath(route).length).toBeCloseTo(6 + 2 * (1 + BODY_RADIUS));
  });

  it("aucun passage : null", () => {
    expect(findRoute({ x: -3, z: 0 }, { x: 3, z: 0 }, [box(-0.5, 0.5, -5, 5)], BOUNDS)).toBeNull();
  });

  it("départ ou arrivée dans un obstacle : null", () => {
    const wall = box(-4, -2, -1, 1);
    expect(findRoute({ x: -3, z: 0 }, { x: 3, z: 0 }, [wall], BOUNDS)).toBeNull();
    expect(findRoute({ x: 3, z: 0 }, { x: -3, z: 0 }, [wall], BOUNDS)).toBeNull();
  });

  it("départ et arrivée confondus : un point", () => {
    expect(findRoute({ x: 1, z: 1 }, { x: 1, z: 1 }, [], BOUNDS)).toEqual([{ x: 1, z: 1 }]);
  });
});

describe("pointAt et headingAt : position et direction le long du trajet", () => {
  const path = createPath([
    { x: 0, z: 0 },
    { x: 2, z: 0 },
    { x: 2, z: -3 },
  ]);

  it("avance le long des segments, borné aux extrémités", () => {
    expect(path.length).toBe(5);
    expect(pointAt(path, -1)).toEqual({ x: 0, z: 0 });
    expect(pointAt(path, 1)).toEqual({ x: 1, z: 0 });
    expect(pointAt(path, 3)).toEqual({ x: 2, z: -1 });
    expect(pointAt(path, 9)).toEqual({ x: 2, z: -3 });
  });

  it("l'avant d'un personnage est -Z : le cap suit le sens de la marche", () => {
    expect(headingAt(path, 1, 1)).toBeCloseTo(-Math.PI / 2);
    expect(headingAt(path, 1, -1)).toBeCloseTo(Math.PI / 2);
    expect(headingAt(path, 4, 1)).toBeCloseTo(0);
    expect(Math.abs(headingAt(path, 4, -1))).toBeCloseTo(Math.PI);
  });
});

describe("turnTowards : l'agent pivote au lieu de sauter d'un cap à l'autre", () => {
  it("tourne d'au plus un pas, par le côté le plus court, puis s'arrête sur le cap", () => {
    expect(turnTowards(0, 1, 0.3)).toBeCloseTo(0.3);
    expect(turnTowards(0, -1, 0.3)).toBeCloseTo(-0.3);
    expect(turnTowards(3, -3, 0.1)).toBeCloseTo(3.1);
    expect(turnTowards(0.9, 1, 0.3)).toBe(1);
    // Même cap à un tour près : arrivé.
    expect(turnTowards(Math.PI, -Math.PI, 0.3)).toBe(-Math.PI);
  });
});
