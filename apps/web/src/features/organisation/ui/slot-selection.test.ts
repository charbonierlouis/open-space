import { describe, expect, it } from "vitest";
import { resolveSlot } from "./slot-selection";

const free = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
];

describe("resolveSlot : l'emplacement choisi reste toujours valide", () => {
  it("garde le choix s'il est libre", () => {
    expect(resolveSlot({ x: 1, y: 0 }, free)).toEqual({ x: 1, y: 0 });
  });

  it("propose le premier emplacement libre sans choix", () => {
    expect(resolveSlot(null, free)).toEqual({ x: 0, y: -1 });
  });

  it("abandonne un choix qui n'est plus libre (plan rafraîchi)", () => {
    expect(resolveSlot({ x: 9, y: 9 }, free)).toEqual({ x: 0, y: -1 });
  });

  it("n'a rien à proposer quand il n'y a aucun emplacement libre", () => {
    expect(resolveSlot({ x: 1, y: 0 }, [])).toBeNull();
  });
});
