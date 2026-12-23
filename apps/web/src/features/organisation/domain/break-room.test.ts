import { describe, expect, it } from "vitest";
import { openBreakRoom } from "./break-room";

const office = { x: 0, y: 0 };

describe("openBreakRoom (salle de pause partagée, #250)", () => {
  it("prend la cellule libre choisie, voisine d'une pièce existante", () => {
    expect(openBreakRoom(null, [office], { x: 1, y: 0 }, 5)).toEqual({
      ok: true,
      value: { slot: { x: 1, y: 0 }, createdAt: 5 },
    });
  });

  it("refuse une seconde salle de pause, avant même de juger l'emplacement", () => {
    const existing = { slot: { x: 1, y: 0 }, createdAt: 1 };
    expect(openBreakRoom(existing, [office], { x: 40, y: 0 }, 5)).toMatchObject({
      ok: false,
      error: { code: "break_room_exists" },
    });
  });

  it("refuse une cellule occupée, isolée ou hors de l'étage", () => {
    const codeOf = (x: number, y: number) => {
      const result = openBreakRoom(null, [office], { x, y }, 5);
      return result.ok ? "ok" : result.error.code;
    };
    expect(codeOf(0, 0)).toBe("slot_taken");
    expect(codeOf(3, 0)).toBe("slot_not_adjacent");
    expect(codeOf(51, 0)).toBe("invalid");
  });
});
