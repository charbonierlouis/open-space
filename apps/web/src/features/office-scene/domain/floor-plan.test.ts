import { describe, expect, it } from "vitest";
import { DEFAULT_SEATS } from "./default-office";
import { computeFloorPlan, ROOM_GAP, type OfficeRoomInput, type PlacedRoom } from "./floor-plan";
import { computeOfficeLayout } from "./office-layout";

const input = (
  id: string,
  seats: number,
  occupants: OfficeRoomInput["occupants"] = [],
): OfficeRoomInput => ({ id, name: `Bureau ${id}`, seats, occupants });

const bounds = (room: PlacedRoom) => ({
  minX: room.center.x - room.room.width / 2,
  maxX: room.center.x + room.room.width / 2,
  minZ: room.center.z - room.room.depth / 2,
  maxZ: room.center.z + room.room.depth / 2,
});

/** Écart minimal entre deux pièces (négatif : elles se chevauchent). */
const gapBetween = (a: PlacedRoom, b: PlacedRoom) => {
  const ra = bounds(a);
  const rb = bounds(b);
  const gapX = Math.max(rb.minX - ra.maxX, ra.minX - rb.maxX);
  const gapZ = Math.max(rb.minZ - ra.maxZ, ra.minZ - rb.maxZ);
  return Math.max(gapX, gapZ);
};

describe("computeFloorPlan : repli sans bureau", () => {
  it("affiche le bureau par défaut (DEFAULT_SEATS postes, sans identifiant ni nom)", () => {
    const plan = computeFloorPlan([]);
    expect(plan.rooms).toHaveLength(1);
    const [room] = plan.rooms;
    expect(room!.officeId).toBeNull();
    expect(room!.name).toBe("");
    expect(room!.center).toEqual({ x: 0, z: 0 });
    expect(room!.workstations).toHaveLength(DEFAULT_SEATS);
    expect(room!.room).toEqual(computeOfficeLayout({ seats: DEFAULT_SEATS }).room);
    expect(room!.workstations.every((w) => w.occupant === null)).toBe(true);
  });
});

describe("computeFloorPlan : une pièce par bureau", () => {
  it("dimensionne chaque pièce selon ses postes", () => {
    const plan = computeFloorPlan([input("a", 3), input("b", 6)]);
    expect(plan.rooms.map((r) => r.room)).toEqual([
      computeOfficeLayout({ seats: 3 }).room,
      computeOfficeLayout({ seats: 6 }).room,
    ]);
    expect(plan.rooms.map((r) => r.workstations.length)).toEqual([3, 6]);
  });

  it("conserve l'ordre et l'identité des bureaux", () => {
    const plan = computeFloorPlan([input("a", 4), input("b", 5), input("c", 3)]);
    expect(plan.rooms.map((r) => [r.officeId, r.name])).toEqual([
      ["a", "Bureau a"],
      ["b", "Bureau b"],
      ["c", "Bureau c"],
    ]);
  });

  it("borne les places hors limites comme le fait la disposition", () => {
    const plan = computeFloorPlan([input("a", 99)]);
    expect(plan.rooms[0]!.workstations).toHaveLength(6);
  });

  it("une seule pièce est centrée sur l'origine", () => {
    const plan = computeFloorPlan([input("a", 4)]);
    expect(plan.rooms[0]!.center).toEqual({ x: 0, z: 0 });
    const { width, depth } = plan.rooms[0]!.room;
    expect(plan.footprint).toEqual({
      minX: -width / 2,
      maxX: width / 2,
      minZ: -depth / 2,
      maxZ: depth / 2,
    });
  });

  it("place les pièces sans chevauchement, séparées d'au moins ROOM_GAP", () => {
    for (const count of [2, 3, 4, 5, 7, 20]) {
      const inputs = Array.from({ length: count }, (_, i) => input(`o${i}`, 3 + (i % 4)));
      const { rooms } = computeFloorPlan(inputs);
      for (let i = 0; i < rooms.length; i += 1) {
        for (let j = i + 1; j < rooms.length; j += 1) {
          expect(gapBetween(rooms[i]!, rooms[j]!)).toBeGreaterThanOrEqual(ROOM_GAP - 1e-9);
        }
      }
    }
  });

  it("l'emprise englobe toutes les pièces et est centrée sur l'origine", () => {
    const plan = computeFloorPlan([input("a", 6), input("b", 3), input("c", 5)]);
    const { footprint } = plan;
    for (const room of plan.rooms) {
      const b = bounds(room);
      expect(b.minX).toBeGreaterThanOrEqual(footprint.minX - 1e-9);
      expect(b.maxX).toBeLessThanOrEqual(footprint.maxX + 1e-9);
      expect(b.minZ).toBeGreaterThanOrEqual(footprint.minZ - 1e-9);
      expect(b.maxZ).toBeLessThanOrEqual(footprint.maxZ + 1e-9);
    }
    expect(footprint.minX + footprint.maxX).toBeCloseTo(0);
    expect(footprint.minZ + footprint.maxZ).toBeCloseTo(0);
  });

  it("garde les postes à l'intérieur de leur pièce, en coordonnées de l'étage", () => {
    const plan = computeFloorPlan([input("a", 6), input("b", 4)]);
    for (const room of plan.rooms) {
      const b = bounds(room);
      for (const w of room.workstations) {
        expect(w.position.x).toBeGreaterThan(b.minX);
        expect(w.position.x).toBeLessThan(b.maxX);
        expect(w.position.z).toBeGreaterThan(b.minZ);
        expect(w.position.z).toBeLessThan(b.maxZ);
      }
    }
  });
});

describe("computeFloorPlan : occupants sur les postes", () => {
  const agents = [
    { id: "x", color: "#111111" },
    { id: "y", color: "#222222" },
  ];

  it("place les agents sur les premiers postes, dans l'ordre reçu", () => {
    const [room] = computeFloorPlan([input("a", 4, agents)]).rooms;
    expect(room!.workstations.map((w) => w.occupant)).toEqual([agents[0], agents[1], null, null]);
  });

  it("ignore les agents au-delà du nombre de postes", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, color: "#abcdef" }));
    const [room] = computeFloorPlan([input("a", 3, many)]).rooms;
    expect(room!.workstations.map((w) => w.occupant?.id)).toEqual(["m0", "m1", "m2"]);
  });
});
