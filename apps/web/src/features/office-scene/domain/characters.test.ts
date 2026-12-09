import { describe, expect, it } from "vitest";
import {
  CHAIR_OFFSET_Z,
  SEAT_TOP_Y,
  characterHitVolume,
  hairColorFor,
  placeCharacters,
} from "./characters";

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

describe("characterHitVolume : zone cliquable d'un agent assis (#8)", () => {
  const [character] = placeCharacters([seat(0, { id: "a", color: "#111111" })]);

  it("enveloppe le personnage de l'assise au-dessus des cheveux, centrée sur son pivot", () => {
    const volume = characterHitVolume(character!);
    expect(volume.center.x).toBeCloseTo(character!.pivot.x);
    expect(volume.center.z).toBeCloseTo(character!.pivot.z);
    const bottom = volume.center.y - volume.size.y / 2;
    const top = volume.center.y + volume.size.y / 2;
    expect(bottom).toBeLessThanOrEqual(character!.pivot.y);
    expect(top).toBeGreaterThanOrEqual(character!.pivot.y + 0.95);
  });

  it("reste dans la pièce : plus étroite qu'un poste, sous la hauteur des murs", () => {
    const volume = characterHitVolume(character!);
    expect(volume.size.x).toBeLessThan(1.2);
    expect(volume.size.z).toBeLessThan(1.2);
    expect(volume.center.y + volume.size.y / 2).toBeLessThan(2.5);
  });
});
