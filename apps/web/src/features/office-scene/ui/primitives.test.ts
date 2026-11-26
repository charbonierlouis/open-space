import { describe, expect, it } from "vitest";
import { groupPrimitives, toWorld, type Primitive } from "./primitives";

const prim = (shape: Primitive["shape"], emissive = false): Primitive => ({
  part: "p",
  shape,
  emissive,
  position: [0, 1, 0],
  rotationY: 0,
  size: [1, 1, 1],
  color: "#ffffff",
});

describe("groupPrimitives : un groupe par géométrie et matériau", () => {
  it("regroupe les pièces de même forme et même matériau, en gardant l'ordre", () => {
    const groups = groupPrimitives([
      prim("box"),
      prim("sphere"),
      prim("box"),
      prim("box", true),
      prim("sphere"),
    ]);
    expect(groups.map((g) => [g.shape, g.emissive, g.items.length])).toEqual([
      ["box", false, 2],
      ["sphere", false, 2],
      ["box", true, 1],
    ]);
  });

  it("aucune pièce : aucun groupe", () => {
    expect(groupPrimitives([])).toEqual([]);
  });
});

describe("toWorld : décalage local → repère de la scène", () => {
  it("sans rotation, ajoute simplement l'origine", () => {
    expect(toWorld({ x: 2, z: 3 }, 0, [1, 0.5, -1])).toEqual([3, 0.5, 2]);
  });

  it("tourne autour de Y (le +Z local devient +X pour un quart de tour)", () => {
    const [x, y, z] = toWorld({ x: 0, z: 0 }, Math.PI / 2, [0, 1, 1]);
    expect(x).toBeCloseTo(1);
    expect(y).toBe(1);
    expect(z).toBeCloseTo(0);
  });
});
