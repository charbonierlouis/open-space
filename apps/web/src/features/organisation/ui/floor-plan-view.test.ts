import { describe, expect, it } from "vitest";
import { PLAN_CELL, buildFloorPlan, slotCenter } from "./floor-plan-view";

const room = (x: number, y: number, name = "Pièce") => ({
  slot: { x, y },
  name,
  ambiance: "light_wood" as const,
});

describe("slotCenter : projection isométrique d'une cellule", () => {
  it("x croît vers la droite et le bas, y vers la gauche et le bas (comme la scène)", () => {
    const origin = slotCenter({ x: 0, y: 0 });
    expect(origin).toEqual({ x: 0, y: 0 });
    expect(slotCenter({ x: 1, y: 0 })).toEqual({ x: PLAN_CELL.halfWidth, y: PLAN_CELL.halfHeight });
    expect(slotCenter({ x: 0, y: 1 })).toEqual({
      x: -PLAN_CELL.halfWidth,
      y: PLAN_CELL.halfHeight,
    });
  });
});

describe("buildFloorPlan", () => {
  it("dessine les pièces, les emplacements libres et le choix, du fond vers l'avant", () => {
    const plan = buildFloorPlan(
      [room(0, 0), room(1, 0)],
      [
        { x: 0, y: 1 },
        { x: 2, y: 0 },
      ],
      {
        x: 2,
        y: 0,
      },
    );
    expect(plan.cells.map((cell) => [cell.kind, cell.slot.x, cell.slot.y])).toEqual([
      ["room", 0, 0],
      ["room", 1, 0],
      ["free", 0, 1],
      ["chosen", 2, 0],
    ]);
  });

  it("garde le nom et l'ambiance des pièces", () => {
    const plan = buildFloorPlan([{ ...room(0, 0, "Studio"), ambiance: "gaming" }], [], null);
    expect(plan.cells[0]).toMatchObject({ kind: "room", name: "Studio", ambiance: "gaming" });
  });

  it("ignore un choix qui n'est pas un emplacement libre (plan toujours valide)", () => {
    const plan = buildFloorPlan([room(0, 0)], [{ x: 1, y: 0 }], { x: 9, y: 9 });
    expect(plan.cells.some((cell) => cell.kind === "chosen")).toBe(false);
    expect(plan.cells).toHaveLength(2);
  });

  it("ne dessine qu'un losange par cellule, quatre sommets", () => {
    const plan = buildFloorPlan([room(0, 0)], [], null);
    expect(plan.cells[0]?.points.split(" ")).toHaveLength(4);
  });

  it("la boîte de vue contient tous les sommets, avec une marge", () => {
    const plan = buildFloorPlan([room(0, 0), room(0, 1)], [{ x: 3, y: 0 }], null);
    const { minX, minY, width, height } = plan.viewBox;
    for (const cell of plan.cells) {
      for (const point of cell.points.split(" ")) {
        const [x = Number.NaN, y = Number.NaN] = point.split(",").map(Number);
        expect(x).toBeGreaterThan(minX);
        expect(x).toBeLessThan(minX + width);
        expect(y).toBeGreaterThan(minY);
        expect(y).toBeLessThan(minY + height);
      }
    }
  });

  it("relie le choix à chaque pièce voisine par une porte, au milieu du côté commun", () => {
    const plan = buildFloorPlan([room(0, 0), room(2, 1), room(5, 5)], [{ x: 1, y: 0 }], {
      x: 1,
      y: 0,
    });
    expect(plan.doors).toHaveLength(1);
    const door = plan.doors[0]!;
    const middle = { x: (door.from.x + door.to.x) / 2, y: (door.from.y + door.to.y) / 2 };
    const a = slotCenter({ x: 0, y: 0 });
    const b = slotCenter({ x: 1, y: 0 });
    expect(middle.x).toBeCloseTo((a.x + b.x) / 2);
    expect(middle.y).toBeCloseTo((a.y + b.y) / 2);
  });

  it("la porte suit le côté commun des deux losanges", () => {
    // Voisine en x + 1 : le côté commun va de (+halfWidth, 0) à (0, +halfHeight) (direction (-w, +h)).
    const plan = buildFloorPlan([room(0, 0)], [{ x: 1, y: 0 }], { x: 1, y: 0 });
    const door = plan.doors[0]!;
    const along = { x: door.to.x - door.from.x, y: door.to.y - door.from.y };
    expect(along.x * PLAN_CELL.halfHeight + along.y * PLAN_CELL.halfWidth).toBeCloseTo(0);
    expect(Math.hypot(along.x, along.y)).toBeGreaterThan(0);
  });

  it("une porte par voisine du choix : quatre voisines, quatre portes", () => {
    const plan = buildFloorPlan(
      [room(1, 0), room(-1, 0), room(0, 1), room(0, -1)],
      [{ x: 0, y: 0 }],
      { x: 0, y: 0 },
    );
    expect(plan.doors).toHaveLength(4);
  });

  it("sans choix, aucune porte", () => {
    expect(buildFloorPlan([room(0, 0)], [{ x: 1, y: 0 }], null).doors).toEqual([]);
  });
});
