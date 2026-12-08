import { describe, expect, it } from "vitest";
import { toOfficeRooms } from "./to-office-rooms";

const office = (
  id: string,
  seats = 4,
  slot: { x: number; y: number } = { x: 0, y: 0 },
  ambiance: "light_wood" | "gaming" | "garden" | "carpet" = "light_wood",
) => ({ id, name: `Bureau ${id}`, seats, slot, ambiance });
const agent = (id: string, color: string) => ({ id, appearance: { color } });

describe("toOfficeRooms (Organisation → modèle de la scène)", () => {
  it("donne une pièce par bureau, dans l'ordre reçu", () => {
    expect(toOfficeRooms([office("a", 3), office("b", 6)], {})).toEqual([
      {
        id: "a",
        name: "Bureau a",
        seats: 3,
        slot: { x: 0, y: 0 },
        ambiance: "light_wood",
        occupants: [],
      },
      {
        id: "b",
        name: "Bureau b",
        seats: 6,
        slot: { x: 0, y: 0 },
        ambiance: "light_wood",
        occupants: [],
      },
    ]);
  });

  it("transmet l'emplacement et l'ambiance de chaque bureau", () => {
    const rooms = toOfficeRooms(
      [office("a", 4, { x: 2, y: -1 }, "gaming"), office("b", 4, { x: 3, y: -1 }, "garden")],
      {},
    );
    expect(rooms.map((r) => [r.slot, r.ambiance])).toEqual([
      [{ x: 2, y: -1 }, "gaming"],
      [{ x: 3, y: -1 }, "garden"],
    ]);
  });

  it("place les agents du bureau comme occupants, dans l'ordre de recrutement", () => {
    const rooms = toOfficeRooms([office("a"), office("b")], {
      a: [agent("x", "#111111"), agent("y", "#222222")],
      b: [agent("z", "#333333")],
    });
    expect(rooms[0]!.occupants).toEqual([
      { id: "x", color: "#111111" },
      { id: "y", color: "#222222" },
    ]);
    expect(rooms[1]!.occupants).toEqual([{ id: "z", color: "#333333" }]);
  });

  it("aucun bureau : aucune pièce (la scène retombe sur le bureau par défaut)", () => {
    expect(toOfficeRooms([], {})).toEqual([]);
  });

  it("marque les occupants dont l'agent pilote un navigateur (écran partagé)", () => {
    const rooms = toOfficeRooms(
      [office("a")],
      { a: [agent("a1", "#111111"), agent("a2", "#222222")] },
      new Set(["a2"]),
    );
    expect(rooms[0]!.occupants).toEqual([
      { id: "a1", color: "#111111" },
      { id: "a2", color: "#222222", sharingScreen: true },
    ]);
  });
});
