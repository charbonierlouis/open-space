import { describe, expect, it } from "vitest";
import {
  CELL_DEPTH,
  CELL_WIDTH,
  DOOR_WIDTH,
  cellCenter,
  cellFootprint,
  doorZones,
  neighbourSlot,
  slotsFootprint,
} from "./building-grid";
import { computeOfficeLayout } from "./office-layout";

describe("grille de parcelles : correspondance slot → monde", () => {
  it("x croît vers +X et y croît vers +Z (vers l'avant de l'écran), l'origine au centre de (0, 0)", () => {
    expect(cellCenter({ x: 0, y: 0 })).toEqual({ x: 0, z: 0 });
    expect(cellCenter({ x: 1, y: 0 })).toEqual({ x: CELL_WIDTH, z: 0 });
    expect(cellCenter({ x: 0, y: 1 })).toEqual({ x: 0, z: CELL_DEPTH });
    expect(cellCenter({ x: -2, y: -1 })).toEqual({ x: -2 * CELL_WIDTH, z: -CELL_DEPTH });
  });

  it("la cellule est assez grande pour la plus grande pièce (6 postes)", () => {
    const biggest = computeOfficeLayout({ seats: 6 }).room;
    expect(CELL_WIDTH).toBeGreaterThanOrEqual(biggest.width);
    expect(CELL_DEPTH).toBeGreaterThanOrEqual(biggest.depth);
  });

  it("deux cellules voisines sont collées : elles partagent exactement un côté", () => {
    const a = cellFootprint({ x: 0, y: 0 });
    const east = cellFootprint({ x: 1, y: 0 });
    const south = cellFootprint({ x: 0, y: 1 });
    expect(east.minX).toBeCloseTo(a.maxX);
    expect(east.minZ).toBeCloseTo(a.minZ);
    expect(south.minZ).toBeCloseTo(a.maxZ);
    expect(south.minX).toBeCloseTo(a.minX);
  });

  it("le voisin du nord est derrière (y - 1, vers -Z), celui de l'ouest à gauche (x - 1)", () => {
    expect(neighbourSlot({ x: 2, y: 3 }, "north")).toEqual({ x: 2, y: 2 });
    expect(neighbourSlot({ x: 2, y: 3 }, "south")).toEqual({ x: 2, y: 4 });
    expect(neighbourSlot({ x: 2, y: 3 }, "west")).toEqual({ x: 1, y: 3 });
    expect(neighbourSlot({ x: 2, y: 3 }, "east")).toEqual({ x: 3, y: 3 });
  });

  it("l'emprise de plusieurs cellules est leur union ; aucune cellule : null", () => {
    expect(slotsFootprint([])).toBeNull();
    const fp = slotsFootprint([
      { x: 0, y: 0 },
      { x: 2, y: 1 },
    ])!;
    expect(fp.minX).toBeCloseTo(-CELL_WIDTH / 2);
    expect(fp.maxX).toBeCloseTo(2.5 * CELL_WIDTH);
    expect(fp.minZ).toBeCloseTo(-CELL_DEPTH / 2);
    expect(fp.maxZ).toBeCloseTo(1.5 * CELL_DEPTH);
  });
});

describe("zones des portes", () => {
  it("une zone par côté, centrée sur le milieu du côté, au moins aussi large que la porte", () => {
    const zones = doorZones();
    expect(Object.keys(zones).sort()).toEqual(["east", "north", "south", "west"]);
    const north = zones.north;
    expect((north.minX + north.maxX) / 2).toBeCloseTo(0);
    expect(north.maxX - north.minX).toBeGreaterThanOrEqual(DOOR_WIDTH);
    expect(north.minZ).toBeCloseTo(-CELL_DEPTH / 2);
    const east = zones.east;
    expect((east.minZ + east.maxZ) / 2).toBeCloseTo(0);
    expect(east.maxX).toBeCloseTo(CELL_WIDTH / 2);
  });
});
