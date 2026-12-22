import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { BREAK_ROOM_LABEL, breakRoomFailureMessage, floorRooms } from "./break-room-view";

describe("salle de pause : présentation (#250)", () => {
  it("figure parmi les pièces du plan, après les bureaux ; absente, elle n'y est pas", () => {
    const offices = [officeFixture({ name: "Studio" })];
    expect(floorRooms(offices, null).map((room) => room.name)).toEqual(["Studio"]);
    const rooms = floorRooms(offices, { slot: { x: 1, y: 0 }, createdAt: 1 });
    expect(rooms.map((room) => room.name)).toEqual(["Studio", BREAK_ROOM_LABEL]);
    expect(rooms[1]?.slot).toEqual({ x: 1, y: 0 });
  });

  it("explique un échec en français, sans code technique", () => {
    const rejected = (code: string) =>
      breakRoomFailureMessage({ kind: "rejected", code, message: "Message de l'API." });
    expect(rejected("break_room_exists")).toContain("existe déjà");
    expect(rejected("slot_taken")).toContain("vient d'être pris");
    expect(rejected("autre")).toBe("Message de l'API.");
    expect(breakRoomFailureMessage({ kind: "unavailable" })).toContain("n'a pas répondu");
    expect(breakRoomFailureMessage({ kind: "not_ready" })).toContain("réessayez");
  });
});
