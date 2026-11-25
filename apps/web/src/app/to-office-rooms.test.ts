import { describe, expect, it } from "vitest";
import { toOfficeRooms } from "./to-office-rooms";

const office = (id: string, seats = 4) => ({ id, name: `Bureau ${id}`, seats });
const agent = (id: string, color: string) => ({ id, appearance: { color } });

describe("toOfficeRooms (Organisation → modèle de la scène)", () => {
  it("donne une pièce par bureau, dans l'ordre reçu", () => {
    expect(toOfficeRooms([office("a", 3), office("b", 6)], {})).toEqual([
      { id: "a", name: "Bureau a", seats: 3, occupants: [] },
      { id: "b", name: "Bureau b", seats: 6, occupants: [] },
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
});
