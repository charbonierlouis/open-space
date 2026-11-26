import { describe, expect, it } from "vitest";
import { CHAIR_OFFSET_Z, SEAT_TOP_Y, hairColorFor, placeCharacters } from "./characters";

const seat = (rotationY = 0, occupant: { id: string; color: string } | null = null) => ({
  id: "w",
  position: { x: 2, z: 3 },
  rotationY,
  occupant,
});

describe("placeCharacters : personnages assis à leur poste", () => {
  it("un personnage par poste occupé seulement, à la couleur de l'agent", () => {
    const placed = placeCharacters([
      seat(0, { id: "a", color: "#123456" }),
      seat(0, null),
      seat(0, { id: "b", color: "#654321" }),
    ]);
    expect(placed.map((c) => [c.agentId, c.color])).toEqual([
      ["a", "#123456"],
      ["b", "#654321"],
    ]);
  });

  it("le pivot est sur l'assise de la chaise, côté +Z du bureau", () => {
    const [character] = placeCharacters([seat(0, { id: "a", color: "#111111" })]);
    expect(character!.pivot).toEqual({ x: 2, y: SEAT_TOP_Y, z: 3 + CHAIR_OFFSET_Z });
  });

  it("suit la rotation du poste (demi-tour : chaise de l'autre côté)", () => {
    const [character] = placeCharacters([seat(Math.PI, { id: "a", color: "#111111" })]);
    expect(character!.pivot.z).toBeCloseTo(3 - CHAIR_OFFSET_Z);
    expect(character!.rotationY).toBeCloseTo(Math.PI);
  });

  it("regarde l'écran : son avant (-Z local) pointe vers le bureau", () => {
    for (const rotationY of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const [c] = placeCharacters([seat(rotationY, { id: "a", color: "#111111" })]);
      const forward = { x: -Math.sin(c!.rotationY), z: -Math.cos(c!.rotationY) };
      const towardDesk = { x: 2 - c!.pivot.x, z: 3 - c!.pivot.z };
      expect(forward.x * towardDesk.x + forward.z * towardDesk.z).toBeGreaterThan(0.9);
    }
  });

  it("la couleur des cheveux est stable pour un agent et varie d'un agent à l'autre", () => {
    expect(hairColorFor("agent-1")).toBe(hairColorFor("agent-1"));
    const colors = new Set(Array.from({ length: 12 }, (_, i) => hairColorFor(`agent-${i}`)));
    expect(colors.size).toBeGreaterThan(1);
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });
});
