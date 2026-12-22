import { describe, expect, it } from "vitest";
import {
  FURNITURE_CATALOG,
  ROOM_AMBIANCES,
  anchorFurnitureToWalls,
  furnitureFootprint,
  workstationFootprint,
  type FurnitureItem,
} from "./ambiance-furniture";
import {
  CELL_DEPTH,
  CELL_WIDTH,
  CEO_ROOM_SCALE,
  doorZones,
  type Footprint,
} from "./building-grid";
import { BREAK_ROOM_FURNITURE } from "./break-room";
import { findCoffeeCorner, type CoffeeCorner } from "./coffee-corner";
import { computeFloorPlan } from "./floor-plan";
import { computeOfficeLayout, type Workstation } from "./office-layout";

const overlaps = (a: Footprint, b: Footprint) =>
  a.minX < b.maxX - 1e-9 &&
  a.maxX > b.minX + 1e-9 &&
  a.minZ < b.maxZ - 1e-9 &&
  a.maxZ > b.minZ + 1e-9;

/** Postes pour un effectif de 0 à 6 : la grille du bureau, réduite en dessous de 3 (#279). */
const stationsFor = (headcount: number): Workstation[] =>
  computeOfficeLayout({ seats: headcount }).workstations.slice(0, headcount);

const SIZES = [
  { width: CELL_WIDTH, depth: CELL_DEPTH },
  { width: CELL_WIDTH * CEO_ROOM_SCALE, depth: CELL_DEPTH },
  { width: CELL_WIDTH, depth: CELL_DEPTH * CEO_ROOM_SCALE },
];

describe("coin café : aucun chevauchement, pour tout effectif et toute ambiance (#344)", () => {
  for (const ambiance of ROOM_AMBIANCES) {
    for (const headcount of [0, 1, 2, 3, 4, 5, 6]) {
      it(`${ambiance}, ${headcount} poste(s)`, () => {
        for (const dimensions of SIZES) {
          const furniture = anchorFurnitureToWalls(FURNITURE_CATALOG[ambiance], dimensions);
          const stations = stationsFor(headcount).map(workstationFootprint);
          const corner = findCoffeeCorner({ dimensions, furniture, stations });
          expect(corner).not.toBeNull();
          const { counter, waiting } = corner as CoffeeCorner;
          const obstacles = [
            ...stations,
            ...furniture.map(furnitureFootprint),
            ...Object.values(doorZones(dimensions)),
          ];
          for (const area of [furnitureFootprint(counter), waiting]) {
            for (const obstacle of obstacles) expect(overlaps(area, obstacle)).toBe(false);
            expect(area.minX).toBeGreaterThanOrEqual(-dimensions.width / 2 + 0.15 - 1e-9);
            expect(area.maxX).toBeLessThanOrEqual(dimensions.width / 2 - 0.15 + 1e-9);
            expect(area.minZ).toBeGreaterThanOrEqual(-dimensions.depth / 2 + 0.15 - 1e-9);
            expect(area.maxZ).toBeLessThanOrEqual(dimensions.depth / 2 - 0.15 + 1e-9);
          }
        }
      });
    }
  }

  it("deux places devant le comptoir, espacées, tournées vers la machine", () => {
    const corner = findCoffeeCorner({
      dimensions: SIZES[0]!,
      furniture: FURNITURE_CATALOG.light_wood,
      stations: [],
    })!;
    const [a, b] = corner.places;
    expect(corner.places).toHaveLength(2);
    expect(Math.hypot(a!.x - b!.x, a!.z - b!.z)).toBeGreaterThan(1);
    for (const place of corner.places) {
      expect(place.x).toBeGreaterThan(corner.waiting.minX);
      expect(place.x).toBeLessThan(corner.waiting.maxX);
      // Mur nord : l'avant d'un personnage (-Z) est déjà vers le comptoir.
      expect(place.z).toBeGreaterThan(corner.counter.z);
      expect(place.rotationY).toBeCloseTo(0);
    }
  });

  it("ambiance « gaming » : le mur du fond est pris, le comptoir passe contre un autre côté", () => {
    const { counter } = findCoffeeCorner({
      dimensions: SIZES[0]!,
      furniture: FURNITURE_CATALOG.gaming,
      stations: [],
    })!;
    expect(Math.abs(Math.sin(counter.rotationY))).toBeCloseTo(1);
  });

  it("repli : aucune place libre, donc pas de coin café", () => {
    const wall: FurnitureItem = {
      kind: "bookshelf",
      x: 0,
      z: 0,
      width: CELL_WIDTH,
      depth: CELL_DEPTH,
      rotationY: 0,
    };
    expect(
      findCoffeeCorner({ dimensions: SIZES[0]!, furniture: [wall], stations: [] }),
    ).toBeNull();
  });
});

describe("coin café dans le plan de l'étage", () => {
  const input = {
    id: "a",
    name: "A",
    seats: 4,
    slot: { x: 0, y: 0 },
    ambiance: "garden",
    occupants: [],
  } as const;

  it("chaque bureau standard en a un ; ni le bureau du CEO, ni un doublon", () => {
    const plan = computeFloorPlan([
      input,
      { ...input, id: "ceo", kind: "ceo", slot: { x: 1, y: 0 } },
    ]);
    expect(plan.rooms[0]!.coffeeCorner).not.toBeNull();
    expect(plan.rooms[1]!.coffeeCorner).toBeNull();
  });

  it("la salle de pause (#250) : ni poste, ni étiquette de postes, son propre comptoir", () => {
    const plan = computeFloorPlan([input], [{ x: 2, y: 0 }], { slot: { x: 1, y: 0 } });
    const room = plan.rooms.find((candidate) => candidate.kind === "break")!;
    expect(room).toMatchObject({ officeId: null, seats: 0, occupied: 0, workstations: [] });
    expect(room.name).toBe("Salle de pause");
    expect(room.coffeeCorner).not.toBeNull();
    expect(plan.rooms).toHaveLength(2);
    expect(plan.freeCells).toHaveLength(1);
  });

  it("sans bureau chargé, la salle de pause n'est pas affichée (bureau par défaut seul)", () => {
    const plan = computeFloorPlan([], [], { slot: { x: 1, y: 0 } });
    expect(plan.rooms.map((room) => room.kind)).toEqual(["standard"]);
  });
});

describe("mobilier de la salle de pause (#250)", () => {
  it("reste dans la cellule et laisse libres les quatre portes", () => {
    for (const item of BREAK_ROOM_FURNITURE) {
      const area = furnitureFootprint(item);
      expect(area.minX).toBeGreaterThanOrEqual(-CELL_WIDTH / 2 + 0.15);
      expect(area.maxX).toBeLessThanOrEqual(CELL_WIDTH / 2 - 0.15);
      expect(area.minZ).toBeGreaterThanOrEqual(-CELL_DEPTH / 2 + 0.15);
      expect(area.maxZ).toBeLessThanOrEqual(CELL_DEPTH / 2 - 0.15);
      for (const zone of Object.values(doorZones())) expect(overlaps(area, zone)).toBe(false);
    }
  });

  it("canapés, table basse et plantes", () => {
    const count = (kind: string) => BREAK_ROOM_FURNITURE.filter((i) => i.kind === kind).length;
    expect(count("sofa")).toBe(2);
    expect(count("coffee-table")).toBe(1);
    expect(count("plant")).toBeGreaterThanOrEqual(4);
  });
});
