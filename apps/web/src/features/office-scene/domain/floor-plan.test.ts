import { describe, expect, it } from "vitest";
import { CELL_DEPTH, CELL_WIDTH, cellCenter } from "./building-grid";
import { DEFAULT_ROOM_AMBIANCE } from "./ambiance-furniture";
import { DEFAULT_SEATS } from "./default-office";
import { computeFloorPlan, type OfficeRoomInput, type PlacedRoom } from "./floor-plan";
import { computeOfficeLayout } from "./office-layout";

const input = (
  id: string,
  seats: number,
  slot = { x: 0, y: 0 },
  occupants: OfficeRoomInput["occupants"] = [],
  ambiance: OfficeRoomInput["ambiance"] = "light_wood",
): OfficeRoomInput => ({ id, name: `Bureau ${id}`, seats, slot, ambiance, occupants });

const bounds = (room: PlacedRoom) => ({
  minX: room.center.x - room.room.width / 2,
  maxX: room.center.x + room.room.width / 2,
  minZ: room.center.z - room.room.depth / 2,
  maxZ: room.center.z + room.room.depth / 2,
});

describe("computeFloorPlan : repli sans bureau", () => {
  it("affiche le bureau par défaut (DEFAULT_SEATS postes, sans identifiant ni nom), à l'origine", () => {
    const plan = computeFloorPlan([]);
    expect(plan.rooms).toHaveLength(1);
    const [room] = plan.rooms;
    expect(room!.officeId).toBeNull();
    expect(room!.name).toBe("");
    expect(room!.slot).toEqual({ x: 0, y: 0 });
    expect(room!.ambiance).toBe(DEFAULT_ROOM_AMBIANCE);
    expect(room!.center).toEqual({ x: 0, z: 0 });
    expect(room!.workstations).toHaveLength(DEFAULT_SEATS);
    expect(room!.workstations.every((w) => w.occupant === null)).toBe(true);
  });

  it("n'affiche aucun emplacement libre sans bureau (le repli n'est pas une vraie pièce)", () => {
    expect(computeFloorPlan([], [{ x: 0, y: 0 }]).freeCells).toEqual([]);
  });
});

describe("computeFloorPlan : une pièce par bureau, à son emplacement", () => {
  it("toutes les pièces ont la taille de la cellule, quel que soit le nombre de postes", () => {
    const plan = computeFloorPlan([input("a", 3, { x: 0, y: 0 }), input("b", 6, { x: 1, y: 0 })]);
    for (const room of plan.rooms) {
      expect(room.room.width).toBe(CELL_WIDTH);
      expect(room.room.depth).toBe(CELL_DEPTH);
    }
    expect(plan.rooms.map((r) => r.workstations.length)).toEqual([3, 6]);
  });

  it("conserve l'ordre, l'identité, l'ambiance et l'emplacement des bureaux", () => {
    const plan = computeFloorPlan([
      input("a", 4, { x: 0, y: 0 }, [], "gaming"),
      input("b", 5, { x: 1, y: 0 }, [], "garden"),
    ]);
    expect(plan.rooms.map((r) => [r.officeId, r.name, r.ambiance, r.slot])).toEqual([
      ["a", "Bureau a", "gaming", { x: 0, y: 0 }],
      ["b", "Bureau b", "garden", { x: 1, y: 0 }],
    ]);
  });

  it("deux voisines sont collées : la deuxième est exactement à une cellule de la première", () => {
    const [a, b] = computeFloorPlan([
      input("a", 4, { x: 0, y: 0 }),
      input("b", 4, { x: 1, y: 0 }),
    ]).rooms;
    expect(b!.center.x - a!.center.x).toBeCloseTo(CELL_WIDTH);
    expect(b!.center.z - a!.center.z).toBeCloseTo(0);
    expect(bounds(a!).maxX).toBeCloseTo(bounds(b!).minX);
  });

  it("y croissant va vers l'avant de l'écran (+Z) ; x croissant vers +X", () => {
    const [a, b, c] = computeFloorPlan([
      input("a", 4, { x: 0, y: 0 }),
      input("b", 4, { x: 0, y: 1 }),
      input("c", 4, { x: 1, y: 0 }),
    ]).rooms;
    expect(b!.center.z).toBeGreaterThan(a!.center.z);
    expect(c!.center.x).toBeGreaterThan(a!.center.x);
  });

  it("recentre le bâtiment sur l'origine, quel que soit l'emplacement (même négatif)", () => {
    const plan = computeFloorPlan([input("a", 4, { x: -3, y: 2 }), input("b", 4, { x: -2, y: 2 })]);
    expect(plan.footprint.minX + plan.footprint.maxX).toBeCloseTo(0);
    expect(plan.footprint.minZ + plan.footprint.maxZ).toBeCloseTo(0);
    expect(plan.rooms[1]!.center.x - plan.rooms[0]!.center.x).toBeCloseTo(CELL_WIDTH);
  });

  it("une seule pièce est centrée sur l'origine, l'emprise est sa cellule", () => {
    const plan = computeFloorPlan([input("a", 4, { x: 7, y: -4 })]);
    expect(plan.rooms[0]!.center.x).toBeCloseTo(0);
    expect(plan.rooms[0]!.center.z).toBeCloseTo(0);
    expect(plan.footprint.maxX - plan.footprint.minX).toBeCloseTo(CELL_WIDTH);
    expect(plan.footprint.maxZ - plan.footprint.minZ).toBeCloseTo(CELL_DEPTH);
  });

  it("garde les postes à l'intérieur de leur pièce, en coordonnées de l'étage", () => {
    const plan = computeFloorPlan([input("a", 6, { x: 0, y: 0 }), input("b", 4, { x: 0, y: 1 })]);
    for (const room of plan.rooms) {
      const b = bounds(room);
      const layout = computeOfficeLayout({ seats: room.workstations.length });
      room.workstations.forEach((w, i) => {
        expect(w.position.x).toBeCloseTo(room.center.x + layout.workstations[i]!.position.x);
        expect(w.position.x).toBeGreaterThan(b.minX);
        expect(w.position.x).toBeLessThan(b.maxX);
        expect(w.position.z).toBeGreaterThan(b.minZ);
        expect(w.position.z).toBeLessThan(b.maxZ);
      });
    }
  });

  it("borne les places hors limites comme le fait la disposition", () => {
    const [room] = computeFloorPlan([input("a", 99)]).rooms;
    expect(room!.workstations).toHaveLength(6);
    expect(room!.seats).toBe(6);
  });

  it("dix pièces en L et en ligne : aucune ne se chevauche", () => {
    const slots = [
      ...Array.from({ length: 6 }, (_, i) => ({ x: i, y: 0 })),
      ...Array.from({ length: 4 }, (_, i) => ({ x: 0, y: i + 1 })),
    ];
    const { rooms } = computeFloorPlan(slots.map((s, i) => input(`o${i}`, 3 + (i % 4), s)));
    expect(rooms).toHaveLength(10);
    for (let i = 0; i < rooms.length; i += 1) {
      for (let j = i + 1; j < rooms.length; j += 1) {
        const a = bounds(rooms[i]!);
        const b = bounds(rooms[j]!);
        const overlap =
          a.minX < b.maxX - 1e-6 &&
          a.maxX > b.minX + 1e-6 &&
          a.minZ < b.maxZ - 1e-6 &&
          a.maxZ > b.minZ + 1e-6;
        expect(overlap).toBe(false);
      }
    }
  });
});

describe("computeFloorPlan : occupants et étiquette", () => {
  const agents = [
    { id: "x", color: "#111111" },
    { id: "y", color: "#222222" },
  ];

  it("place les agents sur les premiers postes, dans l'ordre reçu", () => {
    const [room] = computeFloorPlan([input("a", 4, { x: 0, y: 0 }, agents)]).rooms;
    expect(room!.workstations.map((w) => w.occupant)).toEqual([agents[0], agents[1], null, null]);
  });

  it("ignore les agents au-delà du nombre de postes", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, color: "#abcdef" }));
    const [room] = computeFloorPlan([input("a", 3, { x: 0, y: 0 }, many)]).rooms;
    expect(room!.workstations.map((w) => w.occupant?.id)).toEqual(["m0", "m1", "m2"]);
    expect(room!.occupied).toBe(3);
  });

  it("compte les postes occupés et les postes de la pièce", () => {
    const [room] = computeFloorPlan([input("a", 5, { x: 0, y: 0 }, agents)]).rooms;
    expect([room!.occupied, room!.seats]).toEqual([2, 5]);
  });
});

describe("computeFloorPlan : emplacements libres", () => {
  const free = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ];

  it("place chaque cellule libre sur la grille, collée aux pièces", () => {
    const plan = computeFloorPlan([input("a", 4, { x: 0, y: 0 })], free);
    expect(plan.freeCells.map((c) => c.slot)).toEqual(free);
    const room = plan.rooms[0]!;
    const [east, south] = plan.freeCells;
    expect(east!.center.x - room.center.x).toBeCloseTo(CELL_WIDTH);
    expect(south!.center.z - room.center.z).toBeCloseTo(CELL_DEPTH);
  });

  it("l'emprise du bâtiment englobe les cellules libres affichées", () => {
    const withFree = computeFloorPlan([input("a", 4, { x: 0, y: 0 })], free);
    const without = computeFloorPlan([input("a", 4, { x: 0, y: 0 })]);
    expect(withFree.footprint.maxX - withFree.footprint.minX).toBeCloseTo(2 * CELL_WIDTH);
    expect(withFree.footprint.maxZ - withFree.footprint.minZ).toBeCloseTo(2 * CELL_DEPTH);
    expect(without.footprint.maxX - without.footprint.minX).toBeCloseTo(CELL_WIDTH);
    expect(withFree.footprint.minX + withFree.footprint.maxX).toBeCloseTo(0);
  });

  it("garde le même repère pour les pièces et les cellules libres", () => {
    const plan = computeFloorPlan([input("a", 4, { x: 2, y: 2 })], [{ x: 3, y: 2 }]);
    const expected = cellCenter({ x: 3, y: 2 }).x - cellCenter({ x: 2, y: 2 }).x;
    expect(plan.freeCells[0]!.center.x - plan.rooms[0]!.center.x).toBeCloseTo(expected);
  });
});
