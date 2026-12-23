import { describe, expect, it } from "vitest";
import { AMBIANCE_STYLES, furnitureFootprint } from "./ambiance-furniture";
import { CELL_DEPTH, CELL_WIDTH, doorZones, layoutCells, type Footprint } from "./building-grid";
import {
  CEO_DESK,
  CEO_DESK_FOOTPRINT,
  CEO_FURNITURE,
  CEO_WEST_BAYS,
  ceoDeskFootprint,
  CEO_ROOM_SCALE,
  CEO_STYLE,
  roomFurnitureOf,
  roomStyleOf,
} from "./ceo-office";
import { computeFloorPlan, type OfficeRoomInput, type PlacedRoom } from "./floor-plan";
import { roomLabelDisplay } from "./room-label";

const room = (
  id: string,
  slot: { x: number; y: number },
  kind?: "ceo",
  occupants: OfficeRoomInput["occupants"] = [],
): OfficeRoomInput => ({
  id,
  name: id,
  seats: kind ? 6 : 4,
  slot,
  ambiance: kind ? "carpet" : "light_wood",
  occupants,
  ...(kind ? { kind } : {}),
});

const rect = (r: { center: { x: number; z: number }; room: { width: number; depth: number } }) => ({
  minX: r.center.x - r.room.width / 2,
  maxX: r.center.x + r.room.width / 2,
  minZ: r.center.z - r.room.depth / 2,
  maxZ: r.center.z + r.room.depth / 2,
});
const overlaps = (a: Footprint, b: Footprint) =>
  a.minX < b.maxX - 1e-9 &&
  a.maxX > b.minX + 1e-9 &&
  a.minZ < b.maxZ - 1e-9 &&
  a.maxZ > b.minZ + 1e-9;

describe("bureau du CEO : taille et placement (#89)", () => {
  const plan = computeFloorPlan(
    [
      room("ceo", { x: 0, y: 0 }, "ceo", [{ id: "ceo-agent", color: "#c9a227" }]),
      room("est", { x: 1, y: 0 }),
      room("sud", { x: 0, y: 1 }),
      room("diag", { x: 1, y: 1 }),
    ],
    [{ x: -1, y: 0 }],
  );
  const ceo = plan.rooms.find((r) => r.officeId === "ceo") as PlacedRoom;

  it("est 1,5 fois plus grand qu'un bureau standard, dans les deux sens", () => {
    expect(CEO_ROOM_SCALE).toBe(1.5);
    expect(ceo.kind).toBe("ceo");
    expect(ceo.room.width).toBeCloseTo(CELL_WIDTH * 1.5);
    expect(ceo.room.depth).toBeCloseTo(CELL_DEPTH * 1.5);
  });

  it("est plus grand que toutes les autres pièces (visible au premier coup d'oeil)", () => {
    for (const other of plan.rooms.filter((r) => r !== ceo)) {
      expect(other.kind).toBe("standard");
      expect(ceo.room.width * ceo.room.depth).toBeGreaterThan(other.room.width * other.room.depth);
    }
  });

  it("aucune pièce ne se chevauche, et le bureau du CEO touche ses voisines (couloir par la porte)", () => {
    for (const a of plan.rooms) {
      for (const b of plan.rooms) {
        if (a !== b) expect(overlaps(rect(a), rect(b))).toBe(false);
      }
    }
    const est = plan.rooms.find((r) => r.officeId === "est")!;
    const sud = plan.rooms.find((r) => r.officeId === "sud")!;
    expect(rect(est).minX).toBeCloseTo(rect(ceo).maxX);
    expect(rect(sud).minZ).toBeCloseTo(rect(ceo).maxZ);
  });

  it("les pièces d'une même rangée ou colonne partagent le côté commun (porte centrée possible)", () => {
    const est = plan.rooms.find((r) => r.officeId === "est")!;
    const sud = plan.rooms.find((r) => r.officeId === "sud")!;
    expect(est.room.depth).toBeCloseTo(ceo.room.depth);
    expect(est.center.z).toBeCloseTo(ceo.center.z);
    expect(sud.room.width).toBeCloseTo(ceo.room.width);
    expect(sud.center.x).toBeCloseTo(ceo.center.x);
  });

  it("l'emplacement libre voisin prend la taille de sa rangée", () => {
    const [cell] = plan.freeCells;
    expect(cell!.room.depth).toBeCloseTo(ceo.room.depth);
    expect(cell!.room.width).toBeCloseTo(CELL_WIDTH);
  });

  it("l'emprise du bâtiment contient toutes les pièces et reste centrée sur l'origine", () => {
    const { footprint } = plan;
    expect((footprint.minX + footprint.maxX) / 2).toBeCloseTo(0);
    expect((footprint.minZ + footprint.maxZ) / 2).toBeCloseTo(0);
    for (const r of plan.rooms) {
      expect(rect(r).minX).toBeGreaterThanOrEqual(footprint.minX - 1e-9);
      expect(rect(r).maxZ).toBeLessThanOrEqual(footprint.maxZ + 1e-9);
    }
  });

  it("seul, il est centré sur l'origine", () => {
    const [alone] = computeFloorPlan([room("ceo", { x: 0, y: 0 }, "ceo")]).rooms;
    expect(alone!.center).toEqual({ x: 0, z: 0 });
    expect(alone!.room.width).toBeCloseTo(CELL_WIDTH * 1.5);
  });

  it("sans bureau du CEO, la grille reste uniforme (pas de régression)", () => {
    const cells = layoutCells([{ slot: { x: 0, y: 0 } }, { slot: { x: 1, y: 2 } }]);
    expect(cells[1]!.width).toBe(CELL_WIDTH);
    expect(cells[1]!.depth).toBe(CELL_DEPTH);
    expect(cells[1]!.center.x - cells[0]!.center.x).toBeCloseTo(CELL_WIDTH);
    expect(cells[1]!.center.z - cells[0]!.center.z).toBeCloseTo(2 * CELL_DEPTH);
  });

  it("un seul poste : le bureau design du CEO, occupé par le CEO, face aux baies", () => {
    expect(ceo.workstations).toHaveLength(1);
    const [desk] = ceo.workstations;
    expect(desk!.design).toBe("ceo");
    expect(desk!.occupant?.id).toBe("ceo-agent");
    expect(desk!.position.x).toBeCloseTo(ceo.center.x + CEO_DESK.x);
    expect(desk!.position.z).toBeCloseTo(ceo.center.z + CEO_DESK.z);
    expect(desk!.rotationY).toBeCloseTo(-Math.PI / 2);
    expect(ceo.seats).toBe(1);
    expect(ceo.occupied).toBe(1);
  });

  it("les autres pièces n'ont pas de bureau design", () => {
    const est = plan.rooms.find((r) => r.officeId === "est")!;
    expect(est.workstations.every((w) => w.design === undefined)).toBe(true);
  });
});

describe("bureau du CEO : ambiance fixe et moderne (#89)", () => {
  const ceoRoom = { kind: "ceo", ambiance: "carpet" } as const;

  it("ignore l'ambiance stockée : sol en bois clair et baies vitrées", () => {
    expect(roomStyleOf(ceoRoom)).toBe(CEO_STYLE);
    expect(roomStyleOf({ ...ceoRoom, ambiance: "gaming" })).toBe(CEO_STYLE);
    expect(CEO_STYLE.floor.pattern).toBe("planks");
    expect(CEO_STYLE.glassBays).toBe(true);
    expect(CEO_STYLE.wallNeon).toBeNull();
  });

  it("un bureau standard garde l'ambiance choisie", () => {
    expect(roomStyleOf({ kind: "standard", ambiance: "gaming" })).toBe(AMBIANCE_STYLES.gaming);
    expect(roomFurnitureOf({ kind: "standard", ambiance: "garden" })).not.toBe(CEO_FURNITURE);
  });

  it("le mobilier du CEO est fixe : canapé, table basse, fauteuils, plantes, écran mural", () => {
    expect(roomFurnitureOf(ceoRoom)).toBe(CEO_FURNITURE);
    const kinds = CEO_FURNITURE.map((item) => item.kind);
    for (const kind of ["sofa", "coffee-table", "armchair", "wall-screen", "rug"] as const) {
      expect(kinds, kind).toContain(kind);
    }
    expect(kinds.filter((kind) => kind === "plant").length).toBeGreaterThanOrEqual(3);
  });

  const dims = { width: CELL_WIDTH * 1.5, depth: CELL_DEPTH * 1.5 };

  it("le mobilier reste dans la pièce, hors du bureau et des portes, sans chevauchement", () => {
    const desk = ceoDeskFootprint();
    const solid = CEO_FURNITURE.filter((item) => item.kind !== "rug");
    for (const item of CEO_FURNITURE) {
      const fp = furnitureFootprint(item);
      expect(fp.minX, item.kind).toBeGreaterThanOrEqual(-dims.width / 2 + 0.1);
      expect(fp.maxX, item.kind).toBeLessThanOrEqual(dims.width / 2 - 0.1);
      expect(fp.minZ, item.kind).toBeGreaterThanOrEqual(-dims.depth / 2 + 0.1);
      expect(fp.maxZ, item.kind).toBeLessThanOrEqual(dims.depth / 2 - 0.1);
    }
    for (const item of solid) {
      expect(overlaps(furnitureFootprint(item), desk), item.kind).toBe(false);
      for (const zone of Object.values(doorZones(dims))) {
        expect(overlaps(furnitureFootprint(item), zone), item.kind).toBe(false);
      }
    }
    solid.forEach((a, i) =>
      solid.slice(i + 1).forEach((b) => {
        expect(overlaps(furnitureFootprint(a), furnitureFootprint(b)), `${a.kind}/${b.kind}`).toBe(
          false,
        );
      }),
    );
  });
});

describe("étiquette du bureau du CEO : la place d'une pièce 1,5 fois plus large", () => {
  it("le nom complet tient à un zoom où il serait abrégé dans une cellule standard", () => {
    const base = { name: "Bureau du CEO", occupied: 1, seats: 1, focused: false, zoom: 13 };
    expect(roomLabelDisplay({ ...base, showSeats: false })).not.toBe("Bureau du CEO");
    expect(roomLabelDisplay({ ...base, showSeats: false, widthScale: CEO_ROOM_SCALE })).toBe(
      "Bureau du CEO",
    );
  });
});

describe("étiquette du bureau du CEO : le nom seul", () => {
  it("sans décompte de postes quand showSeats est faux", () => {
    expect(
      roomLabelDisplay({
        name: "Bureau du CEO",
        occupied: 1,
        seats: 1,
        focused: true,
        zoom: 50,
        showSeats: false,
      }),
    ).toBe("Bureau du CEO");
    expect(
      roomLabelDisplay({ name: "Studio", occupied: 1, seats: 4, focused: true, zoom: 50 }),
    ).toBe("Studio · 1/4");
  });
});

describe("bureau design : emprise partagée (#89)", () => {
  it("3,2 × 1,3 m ; l'emprise avec le fauteuil englobe le plateau et le recul de la chaise", () => {
    expect(CEO_DESK_FOOTPRINT).toEqual({ width: 3.2, depth: 1.3 });
    const fp = ceoDeskFootprint();
    expect(fp.maxZ - fp.minZ).toBeCloseTo(3.2);
    // Tourné comme les autres postes : la largeur court le long de Z, le fauteuil recule vers -X.
    expect(fp.maxX).toBeCloseTo(CEO_DESK.x + 0.65);
    expect(fp.minZ).toBeCloseTo(CEO_DESK.z - 1.6);
    expect(fp.minX).toBeLessThan(CEO_DESK.x - 1.3);
  });
});

describe("écran mural : jamais flottant, jamais sur les baies (#89)", () => {
  const dims = { width: CELL_WIDTH * 1.5, depth: CELL_DEPTH * 1.5 };
  const screenOf = (west: boolean) =>
    roomFurnitureOf({
      kind: "ceo",
      ambiance: "carpet",
      backWalls: { north: true, west },
    }).find((item) => item.kind === "wall-screen" || item.kind === "standing-screen")!;

  it("mur ouest présent : écran accroché au mur", () => {
    expect(screenOf(true).kind).toBe("wall-screen");
  });

  it("pas de mur ouest (voisine, cloison basse) : écran sur pied, loin de la cloison", () => {
    const screen = screenOf(false);
    expect(screen.kind).toBe("standing-screen");
    expect(furnitureFootprint(screen).minX).toBeGreaterThan(-dims.width / 2 + 0.3);
  });

  it("l'écran ne touche pas les baies de l'ouest (au moins 0,5 m d'écart)", () => {
    const fp = furnitureFootprint(screenOf(true));
    expect(CEO_WEST_BAYS.maxZ + 0.5).toBeLessThanOrEqual(fp.minZ - 0.07);
    expect(CEO_WEST_BAYS.minZ).toBeLessThan(CEO_WEST_BAYS.maxZ);
  });

  it("le mobilier de la variante sur pied reste dans la pièce, hors portes et bureau", () => {
    const items = roomFurnitureOf({
      kind: "ceo",
      ambiance: "carpet",
      backWalls: { north: true, west: false },
    });
    const desk = ceoDeskFootprint();
    for (const item of items.filter((i) => i.kind !== "rug")) {
      const fp = furnitureFootprint(item);
      expect(fp.minX).toBeGreaterThanOrEqual(-dims.width / 2 + 0.1);
      expect(overlaps(fp, desk)).toBe(false);
      for (const zone of Object.values(doorZones(dims))) expect(overlaps(fp, zone)).toBe(false);
    }
  });

  it("la disposition de l'étage dit quels murs du fond existent", () => {
    const plan = computeFloorPlan([
      room("ceo", { x: 0, y: 0 }, "ceo"),
      room("ouest", { x: -1, y: 0 }),
    ]);
    const ceo = plan.rooms.find((r) => r.kind === "ceo")!;
    expect(ceo.backWalls).toEqual({ north: true, west: false });
    expect(plan.rooms.find((r) => r.kind === "standard")!.backWalls).toEqual({
      north: true,
      west: true,
    });
  });
});
