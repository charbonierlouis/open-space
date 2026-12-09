import { describe, expect, it } from "vitest";
import { toOfficeRooms } from "./to-office-rooms";

describe("toOfficeRooms : bureau du CEO (#89)", () => {
  const ceo = {
    id: "ceo",
    kind: "ceo" as const,
    name: "Bureau du CEO",
    seats: 6,
    slot: { x: 0, y: 0 },
    ambiance: "carpet" as const,
  };
  const standard = {
    ...ceo,
    id: "s",
    kind: "standard" as const,
    name: "Studio",
    ambiance: "garden" as const,
  };

  it("transmet le type de bureau du CEO et marque l'agent CEO", () => {
    const [room] = toOfficeRooms([ceo], {
      ceo: [{ id: "c", kind: "ceo", appearance: { color: "#c9a227" } }],
    });
    expect(room).toMatchObject({
      kind: "ceo",
      occupants: [{ id: "c", color: "#c9a227", ceo: true }],
    });
  });

  it("un bureau standard ne porte ni type ni marque de CEO", () => {
    const [room] = toOfficeRooms([standard], {
      s: [{ id: "a", kind: "hired", appearance: { color: "#111111" } }],
    });
    expect(room).not.toHaveProperty("kind");
    expect(room!.occupants[0]).not.toHaveProperty("ceo");
  });
});
