import { describe, expect, it } from "vitest";
import { toOffice } from "./mappers";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Studio",
  workingDirectory: "apps/web",
  seats: 4,
  slotX: 1,
  slotY: -2,
  ambiance: "garden",
  createdAt: new Date(10),
  updatedAt: new Date(20),
};

describe("toOffice (ligne → entité)", () => {
  it("lit l'emplacement et l'ambiance", () => {
    expect(toOffice(row)).toMatchObject({ slot: { x: 1, y: -2 }, ambiance: "garden" });
  });

  it("échoue explicitement sur une ambiance inconnue en base (pas de cast silencieux)", () => {
    expect(() => toOffice({ ...row, ambiance: "marbre" })).toThrow(/ambiance.*marbre/i);
  });
});
