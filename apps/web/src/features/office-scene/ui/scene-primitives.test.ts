import { describe, expect, it } from "vitest";
import { ROOM_AMBIANCES, FURNITURE_CATALOG } from "../domain/ambiance-furniture";
import { CELL_DEPTH, CELL_WIDTH, DOOR_WIDTH } from "../domain/building-grid";
import { computeFloorPlan, type OfficeRoomInput } from "../domain/floor-plan";
import { buildFurniturePrimitives } from "./furniture-primitives";
import {
  buildFloorPrimitives,
  buildFreeCellPrimitives,
  buildWallPrimitives,
} from "./building-primitives";
import { groupPrimitives } from "./primitives";
import { buildScenePrimitives } from "./scene-primitives";

const room = (
  id: string,
  x: number,
  y: number,
  ambiance: OfficeRoomInput["ambiance"] = "light_wood",
  seats = 4,
): OfficeRoomInput => ({
  id,
  name: id,
  seats,
  slot: { x, y },
  ambiance,
  occupants: [{ id: `${id}-1`, color: "#e11d48" }],
});

/** Types de meubles du catalogue : les pièces d'un meuble portent le nom de son type (« plant-pot »…). */
const FURNITURE_KINDS = new Set(
  Object.values(FURNITURE_CATALOG).flatMap((items) => items.map((i) => i.kind)),
);
const isFurniturePart = (part: string) =>
  part.startsWith("coffee-counter-") ||
  [...FURNITURE_KINDS].some((kind) => part === kind || part.startsWith(`${kind}-`));
/**
 * Formes (pavé, sphère, cylindre) × matériaux (éclairé, émissif) réellement utilisés. La demi-sphère
 * n'a servi qu'aux cheveux : les personnages sont animés à part depuis #8.
 */
const GROUP_COUNT = 5;
const ofPart = <T extends { part: string }>(parts: T[], name: string) =>
  parts.filter((p) => p.part === name);

describe("sols par ambiance", () => {
  it("couvrent exactement la cellule, dessus du sol à y = 0", () => {
    for (const ambiance of ROOM_AMBIANCES) {
      const [placed] = computeFloorPlan([room("a", 0, 0, ambiance)]).rooms;
      const floor = buildFloorPrimitives(placed!, false);
      const minX = Math.min(...floor.map((p) => p.position[0] - p.size[0] / 2));
      const maxX = Math.max(...floor.map((p) => p.position[0] + p.size[0] / 2));
      const minZ = Math.min(...floor.map((p) => p.position[2] - p.size[2] / 2));
      const maxZ = Math.max(...floor.map((p) => p.position[2] + p.size[2] / 2));
      expect(maxX - minX).toBeCloseTo(CELL_WIDTH);
      expect(maxZ - minZ).toBeCloseTo(CELL_DEPTH);
      for (const p of floor) expect(p.position[1] + p.size[1] / 2).toBeCloseTo(0);
    }
  });

  it("parquet : lames de deux teintes ; moquette : un seul bloc ; carrelage : damier", () => {
    const colors = (ambiance: OfficeRoomInput["ambiance"]) => {
      const [placed] = computeFloorPlan([room("a", 0, 0, ambiance)]).rooms;
      const floor = buildFloorPrimitives(placed!, false);
      return { count: floor.length, colors: new Set(floor.map((p) => p.color)).size };
    };
    expect(colors("light_wood").colors).toBe(2);
    expect(colors("light_wood").count).toBeGreaterThan(8);
    expect(colors("carpet")).toEqual({ count: 1, colors: 1 });
    expect(colors("garden").colors).toBe(2);
    expect(colors("gaming").colors).toBe(2);
  });

  it("la pièce ciblée a un sol plus clair", () => {
    const [placed] = computeFloorPlan([room("a", 0, 0, "carpet")]).rooms;
    expect(buildFloorPrimitives(placed!, true)[0]!.color).not.toBe(
      buildFloorPrimitives(placed!, false)[0]!.color,
    );
  });
});

describe("murs, cloisons, portes", () => {
  const walls = (inputs: OfficeRoomInput[]) => buildWallPrimitives(computeFloorPlan(inputs));

  it("pièce seule : murs du fond (nord et ouest) et plinthes, rien côté avant", () => {
    const plan = computeFloorPlan([room("a", 0, 0)]);
    const parts = buildWallPrimitives(plan);
    const wallParts = ofPart(parts, "wall-back");
    expect(wallParts).toHaveLength(2);
    const center = plan.rooms[0]!.center;
    for (const wall of wallParts) {
      const behindZ = wall.position[2] < center.z - CELL_DEPTH / 2 + 0.5;
      const leftX = wall.position[0] < center.x - CELL_WIDTH / 2 + 0.5;
      expect(behindZ || leftX).toBe(true);
    }
    expect(ofPart(parts, "baseboard").length).toBeGreaterThanOrEqual(2);
    expect(ofPart(parts, "partition")).toHaveLength(0);
    expect(ofPart(parts, "door-post")).toHaveLength(0);
  });

  it("deux voisines en X : cloison basse avec une porte centrée, cadre et paillassons", () => {
    const plan = computeFloorPlan([room("a", 0, 0), room("b", 1, 0)]);
    const parts = buildWallPrimitives(plan);
    const boundaryX = (plan.rooms[0]!.center.x + plan.rooms[1]!.center.x) / 2;
    const centerZ = plan.rooms[0]!.center.z;
    const partition = ofPart(parts, "partition");
    expect(partition).toHaveLength(2);
    for (const p of partition) {
      expect(p.position[0]).toBeCloseTo(boundaryX);
      expect(p.position[1] + p.size[1] / 2).toBeLessThan(plan.rooms[0]!.room.wallHeight / 2);
      // Aucun morceau de cloison dans l'ouverture de la porte.
      const near = Math.min(
        Math.abs(p.position[2] - p.size[2] / 2 - centerZ),
        Math.abs(p.position[2] + p.size[2] / 2 - centerZ),
      );
      const covers =
        p.position[2] - p.size[2] / 2 < centerZ - 1e-6 &&
        p.position[2] + p.size[2] / 2 > centerZ + 1e-6;
      expect(covers).toBe(false);
      expect(near).toBeGreaterThanOrEqual(DOOR_WIDTH / 2 - 1e-6);
    }
    expect(ofPart(parts, "door-post")).toHaveLength(2);
    expect(ofPart(parts, "door-lintel")).toHaveLength(1);
    const mats = ofPart(parts, "door-mat");
    expect(mats).toHaveLength(2);
    expect(mats.some((m) => m.position[0] < boundaryX)).toBe(true);
    expect(mats.some((m) => m.position[0] > boundaryX)).toBe(true);
    // Le mur ouest n'existe que pour la première pièce.
    expect(ofPart(parts, "wall-back")).toHaveLength(3);
  });

  it("deux voisines en Z : la cloison court le long de X, la porte est centrée", () => {
    const plan = computeFloorPlan([room("a", 0, 0), room("b", 0, 1)]);
    const parts = buildWallPrimitives(plan);
    const boundaryZ = (plan.rooms[0]!.center.z + plan.rooms[1]!.center.z) / 2;
    for (const p of ofPart(parts, "partition")) expect(p.position[2]).toBeCloseTo(boundaryZ);
    expect(ofPart(parts, "partition")).toHaveLength(2);
    expect(ofPart(parts, "door-mat")).toHaveLength(2);
  });

  it("fenêtres : seulement sur les murs du fond qui existent, selon l'ambiance", () => {
    expect(ofPart(walls([room("a", 0, 0)]), "window-glass").length).toBeGreaterThanOrEqual(2);
    expect(ofPart(walls([room("a", 0, 0, "gaming")]), "window-glass")).toHaveLength(0);
    const alone = ofPart(walls([room("a", 0, 0)]), "window-glass").length;
    const stacked = ofPart(walls([room("a", 0, 0), room("b", 0, 1)]), "window-glass").length;
    // La pièce de devant perd son mur nord, donc sa fenêtre nord.
    expect(stacked).toBeLessThan(2 * alone);
    expect(stacked).toBeGreaterThan(alone);
    for (const p of ofPart(walls([room("a", 0, 0)]), "window-glass")) expect(p.emissive).toBe(true);
  });

  it("gaming : néons de mur émissifs ; couleur des murs propre à l'ambiance", () => {
    const gaming = walls([room("a", 0, 0, "gaming")]);
    expect(ofPart(gaming, "wall-neon").length).toBeGreaterThan(0);
    expect(ofPart(gaming, "wall-neon").every((p) => p.emissive)).toBe(true);
    expect(ofPart(walls([room("a", 0, 0, "carpet")]), "wall-neon")).toHaveLength(0);
    const wallColor = (a: OfficeRoomInput["ambiance"]) =>
      ofPart(walls([room("a", 0, 0, a)]), "wall-back")[0]!.color;
    expect(new Set(ROOM_AMBIANCES.map(wallColor)).size).toBe(4);
  });
});

describe("décor de la maquette (#390)", () => {
  const partsOf = (inputs: OfficeRoomInput[]) =>
    buildScenePrimitives(computeFloorPlan(inputs), null);
  const names = (ambiance: OfficeRoomInput["ambiance"]) =>
    new Set(partsOf([room("a", 0, 0, ambiance)]).map((p) => p.part));

  it("chaque ambiance a son tapis sous les postes et son décor mural", () => {
    for (const ambiance of ROOM_AMBIANCES) expect(names(ambiance)).toContain("desk-rug");
    for (const name of ["clock-face", "picture-frame", "window-mullion"]) {
      expect(names("light_wood"), name).toContain(name);
    }
    expect(names("gaming")).toContain("picture-frame");
    expect(names("garden")).toContain("ivy");
    for (const name of ["clock-face", "picture-frame"]) expect(names("carpet")).toContain(name);
    expect(names("carpet")).toContain("whiteboard-note");
  });

  it("le décor mural disparaît avec le mur (pièce derrière une voisine)", () => {
    const frames = (inputs: OfficeRoomInput[]) => ofPart(partsOf(inputs), "picture-frame").length;
    const alone = frames([room("a", 0, 0)]);
    expect(frames([room("a", 0, 0), room("b", 0, 1)])).toBeLessThan(2 * alone);
  });
});

describe("mobilier et emplacements libres", () => {
  it("chaque meuble du catalogue produit des pièces, dans la cellule de sa pièce", () => {
    for (const ambiance of ROOM_AMBIANCES) {
      const [placed] = computeFloorPlan([room("a", 3, 2, ambiance)]).rooms;
      const parts = buildFurniturePrimitives(placed!);
      expect(parts.length).toBeGreaterThanOrEqual(FURNITURE_CATALOG[ambiance].length);
      for (const p of parts) {
        expect(Math.abs(p.position[0] - placed!.center.x)).toBeLessThanOrEqual(CELL_WIDTH / 2);
        expect(Math.abs(p.position[2] - placed!.center.z)).toBeLessThanOrEqual(CELL_DEPTH / 2);
        expect(p.position[1] - p.size[1] / 2).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });

  it("les meubles lumineux sont émissifs (arcade, néons)", () => {
    const [gaming] = computeFloorPlan([room("a", 0, 0, "gaming")]).rooms;
    const parts = buildFurniturePrimitives(gaming!);
    expect(parts.some((p) => p.emissive && p.part.startsWith("arcade"))).toBe(true);
    expect(parts.some((p) => p.emissive && p.part.startsWith("neon-post"))).toBe(true);
  });

  it("cellule libre : sol fantôme et tirets sur le pourtour, émissifs et au ras du sol", () => {
    const plan = computeFloorPlan([room("a", 0, 0)], [{ x: 1, y: 0 }]);
    const parts = buildFreeCellPrimitives(plan.freeCells);
    expect(ofPart(parts, "free-cell-floor")).toHaveLength(1);
    expect(ofPart(parts, "free-cell-dash").length).toBeGreaterThan(20);
    expect(parts.every((p) => p.emissive)).toBe(true);
    const cell = plan.freeCells[0]!;
    for (const p of parts) {
      expect(Math.abs(p.position[0] - cell.center.x)).toBeLessThanOrEqual(CELL_WIDTH / 2);
      expect(Math.abs(p.position[2] - cell.center.z)).toBeLessThanOrEqual(CELL_DEPTH / 2);
      expect(p.position[1] + p.size[1] / 2).toBeLessThan(0.1);
    }
  });
});

describe("buildScenePrimitives : changement d'ambiance et instanciation", () => {
  it("changer l'ambiance d'un bureau change son sol, ses murs et son mobilier", () => {
    const of = (ambiance: OfficeRoomInput["ambiance"]) =>
      buildScenePrimitives(computeFloorPlan([room("a", 0, 0, ambiance)]), null);
    const signature = (ambiance: OfficeRoomInput["ambiance"]) => {
      const parts = of(ambiance);
      const colors = (name: string) =>
        [...new Set(ofPart(parts, name).map((p) => p.color))].sort().join();
      return {
        floor: colors("floor"),
        walls: colors("wall-back"),
        furniture: [...new Set(parts.filter((p) => isFurniturePart(p.part)).map((p) => p.part))]
          .sort()
          .join(),
      };
    };
    for (const a of ROOM_AMBIANCES) {
      for (const b of ROOM_AMBIANCES) {
        if (a === b) continue;
        const sa = signature(a);
        const sb = signature(b);
        expect(sa.floor).not.toBe(sb.floor);
        expect(sa.walls).not.toBe(sb.walls);
        expect(sa.furniture).not.toBe(sb.furniture);
      }
    }
  });

  it("dix pièces tiennent en au plus 8 groupes instanciés (4 formes × 2 matériaux, un draw call chacun)", () => {
    const slots = [
      ...Array.from({ length: 6 }, (_, i) => ({ x: i, y: 0 })),
      ...Array.from({ length: 4 }, (_, i) => ({ x: 0, y: i + 1 })),
    ];
    const inputs = slots.map((s, i) => room(`o${i}`, s.x, s.y, ROOM_AMBIANCES[i % 4], 3 + (i % 4)));
    const free = [
      { x: 6, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 5 },
    ];
    const parts = buildScenePrimitives(computeFloorPlan(inputs, free), "o3");
    const groups = groupPrimitives(parts);
    // Exactement les combinaisons forme × matériau présentes, une seule fois chacune.
    expect(new Set(groups.map((g) => `${g.shape}:${g.emissive}`)).size).toBe(groups.length);
    expect(groups.length).toBe(GROUP_COUNT);
    expect(groups.some((g) => g.shape === "hemisphere" && g.emissive)).toBe(false);
    expect(parts.length).toBeLessThan(8000);
  });

  it("n'instancie aucun personnage : chaque agent est un avatar animé à part (#8)", () => {
    const parts = buildScenePrimitives(computeFloorPlan([room("a", 0, 0)]), null);
    expect(ofPart(parts, "head")).toHaveLength(0);
    expect(ofPart(parts, "hair")).toHaveLength(0);
    expect(parts.some((p) => p.owner === "a-1")).toBe(false);
  });
});

describe("coin café et salle de pause (#344, #250)", () => {
  it("chaque bureau a son comptoir, habillé selon l'ambiance, posé dans la pièce", () => {
    const colors = ROOM_AMBIANCES.map((ambiance) => {
      const [placed] = computeFloorPlan([room("a", 0, 0, ambiance, 6)]).rooms;
      const parts = buildFurniturePrimitives(placed!);
      const body = ofPart(parts, "coffee-counter-body");
      expect(body, ambiance).toHaveLength(1);
      expect(ofPart(parts, "coffee-counter-machine"), ambiance).toHaveLength(1);
      expect(Math.abs(body[0]!.position[0])).toBeLessThan(CELL_WIDTH / 2);
      expect(Math.abs(body[0]!.position[2])).toBeLessThan(CELL_DEPTH / 2);
      return body[0]!.color;
    });
    expect(new Set(colors).size).toBe(ROOM_AMBIANCES.length);
  });

  it("la salle de pause a ses canapés, sa table basse et aucun poste ; elle est reliée par une porte", () => {
    const plan = computeFloorPlan([room("a", 0, 0)], [], { slot: { x: 1, y: 0 } });
    const parts = buildScenePrimitives(plan, null);
    expect(ofPart(parts, "sofa-base")).toHaveLength(2);
    expect(ofPart(parts, "coffee-table-top")).toHaveLength(1);
    expect(ofPart(parts, "desk-top")).toHaveLength(4);
    expect(ofPart(parts, "door-lintel")).toHaveLength(1);
  });
});
