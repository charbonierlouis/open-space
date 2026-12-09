import { describe, expect, it } from "vitest";
import {
  FURNITURE_CATALOG,
  ROOM_AMBIANCES,
  furnitureFootprint,
  type FurnitureItem,
} from "./ambiance-furniture";
import { CELL_DEPTH, CELL_WIDTH, doorZones, type Footprint } from "./building-grid";
import { roomFurnitureOf } from "./ceo-office";

const overlaps = (a: Footprint, b: Footprint) =>
  a.minX < b.maxX - 1e-9 &&
  a.maxX > b.minX + 1e-9 &&
  a.minZ < b.maxZ - 1e-9 &&
  a.maxZ > b.minZ + 1e-9;

/** Écart entre le meuble et le mur le plus proche sur un axe. */
const gapX = (item: FurnitureItem, width: number) => {
  const fp = furnitureFootprint(item);
  return Math.min(fp.minX + width / 2, width / 2 - fp.maxX);
};
const gapZ = (item: FurnitureItem, depth: number) => {
  const fp = furnitureFootprint(item);
  return Math.min(fp.minZ + depth / 2, depth / 2 - fp.maxZ);
};

describe("mobilier d'une pièce élargie : reste adossé au mur (#89)", () => {
  const wide = { width: CELL_WIDTH * 1.5, depth: CELL_DEPTH };
  const deep = { width: CELL_WIDTH, depth: CELL_DEPTH * 1.5 };

  it("dimensions standard : le catalogue tel quel (même référence)", () => {
    for (const ambiance of ROOM_AMBIANCES) {
      expect(
        roomFurnitureOf({
          kind: "standard",
          ambiance,
          room: { width: CELL_WIDTH, depth: CELL_DEPTH },
        }),
      ).toBe(FURNITURE_CATALOG[ambiance]);
      expect(roomFurnitureOf({ kind: "standard", ambiance })).toBe(FURNITURE_CATALOG[ambiance]);
    }
  });

  it("en largeur : un meuble à moins d'1 m d'un mur garde le même écart avec ce mur", () => {
    for (const ambiance of ROOM_AMBIANCES) {
      const originals = FURNITURE_CATALOG[ambiance];
      const anchored = roomFurnitureOf({ kind: "standard", ambiance, room: wide });
      originals.forEach((item, i) => {
        if (gapX(item, CELL_WIDTH) < 1) {
          expect(gapX(anchored[i]!, wide.width), `${ambiance} ${item.kind}`).toBeCloseTo(
            gapX(item, CELL_WIDTH),
          );
        }
      });
    }
  });

  it("en profondeur : même chose sur l'axe Z", () => {
    for (const ambiance of ROOM_AMBIANCES) {
      const originals = FURNITURE_CATALOG[ambiance];
      const anchored = roomFurnitureOf({ kind: "standard", ambiance, room: deep });
      originals.forEach((item, i) => {
        if (gapZ(item, CELL_DEPTH) < 1) {
          expect(gapZ(anchored[i]!, deep.depth), `${ambiance} ${item.kind}`).toBeCloseTo(
            gapZ(item, CELL_DEPTH),
          );
        }
      });
    }
  });

  it("un meuble loin des murs ne bouge pas, et le reste de l'axe non plus", () => {
    const anchored = roomFurnitureOf({ kind: "standard", ambiance: "gaming", room: wide });
    FURNITURE_CATALOG.gaming.forEach((item, i) => {
      expect(anchored[i]!.z).toBe(item.z);
      if (gapX(item, CELL_WIDTH) >= 1) expect(anchored[i]!.x).toBe(item.x);
    });
  });

  it("reste dans la pièce élargie et hors des portes (zones recalculées pour sa taille)", () => {
    for (const dims of [wide, deep]) {
      for (const ambiance of ROOM_AMBIANCES) {
        for (const item of roomFurnitureOf({ kind: "standard", ambiance, room: dims })) {
          const fp = furnitureFootprint(item);
          expect(fp.minX).toBeGreaterThanOrEqual(-dims.width / 2 + 0.1);
          expect(fp.maxX).toBeLessThanOrEqual(dims.width / 2 - 0.1);
          expect(fp.minZ).toBeGreaterThanOrEqual(-dims.depth / 2 + 0.1);
          expect(fp.maxZ).toBeLessThanOrEqual(dims.depth / 2 - 0.1);
          if (item.kind === "rug") continue;
          for (const zone of Object.values(doorZones(dims))) {
            expect(overlaps(fp, zone), `${ambiance} ${item.kind}`).toBe(false);
          }
        }
      }
    }
  });
});
