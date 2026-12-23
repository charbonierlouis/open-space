import { describe, expect, it } from "vitest";
import { CELL_DEPTH, CELL_WIDTH, DOOR_WIDTH } from "../domain/building-grid";
import { ceoCharacterParts } from "./character-primitives";
import { computeFloorPlan, type OfficeRoomInput } from "../domain/floor-plan";
import { buildFloorPrimitives, buildWallPrimitives } from "./building-primitives";
import { buildCeoDecorPrimitives, buildCeoScreenDigits } from "./ceo-office-primitives";
import { CEO_DESK_FOOTPRINT } from "../domain/ceo-office";
import { buildFurniturePrimitives } from "./furniture-primitives";
import { agentAvatarParts } from "./character-primitives";
import { buildScenePrimitives } from "./scene-primitives";

const input = (
  id: string,
  x: number,
  y: number,
  kind?: "ceo",
  occupants: OfficeRoomInput["occupants"] = [],
): OfficeRoomInput => ({
  id,
  name: id,
  seats: kind ? 6 : 4,
  slot: { x, y },
  ambiance: kind ? "carpet" : "light_wood",
  occupants,
  ...(kind ? { kind } : {}),
});

const ceoOccupant = { id: "ceo-agent", color: "#c9a227", ceo: true as const };
const plan = computeFloorPlan([
  input("ceo", 0, 0, "ceo", [ceoOccupant]),
  input("est", 1, 0, undefined, [{ id: "a1", color: "#e11d48" }]),
]);
const ceo = plan.rooms[0]!;
const parts = <T extends { part: string }>(primitives: T[], name: string) =>
  primitives.filter((p) => p.part === name);

describe("bureau du CEO : sol, murs, baies (#89)", () => {
  it("le sol, en bois clair, couvre toute la pièce agrandie", () => {
    const floor = buildFloorPrimitives(ceo, false);
    const minX = Math.min(...floor.map((p) => p.position[0] - p.size[0] / 2));
    const maxX = Math.max(...floor.map((p) => p.position[0] + p.size[0] / 2));
    const minZ = Math.min(...floor.map((p) => p.position[2] - p.size[2] / 2));
    const maxZ = Math.max(...floor.map((p) => p.position[2] + p.size[2] / 2));
    expect(maxX - minX).toBeCloseTo(CELL_WIDTH * 1.5);
    expect(maxZ - minZ).toBeCloseTo(CELL_DEPTH * 1.5);
    expect(floor.length).toBeGreaterThan(10);
  });

  it("de grandes baies vitrées (verre émissif) habillent les murs du fond, avec la vue sur la ville", () => {
    const walls = buildWallPrimitives(plan);
    const decor = buildCeoDecorPrimitives(plan);
    const all = [...walls, ...decor];
    expect(parts(all, "bay-glass").length).toBeGreaterThanOrEqual(4);
    expect(parts(all, "bay-glass").every((p) => p.emissive)).toBe(true);
    expect(parts(all, "skyline").length).toBeGreaterThanOrEqual(6);
    expect(parts(all, "bay-frame").length).toBeGreaterThan(0);
    // Les baies sont bien plus grandes que les fenêtres d'un bureau standard (2,2 × 1,1).
    const largest = Math.max(
      ...parts(all, "bay-glass").map((p) => Math.max(p.size[0], p.size[2]) * p.size[1]),
    );
    expect(largest).toBeGreaterThan(5);
  });

  it("les murs et cloisons sont posés avec les dimensions de la pièce (porte au centre du côté commun)", () => {
    const walls = buildWallPrimitives(plan);
    const back = parts(walls, "wall-back");
    const north = back.find((p) => Math.abs(p.size[0] - CELL_WIDTH * 1.5) < 1e-9);
    expect(north).toBeDefined();
    // Cloison CEO / est : le long de Z, sur toute la profondeur 1,5 ×, avec une porte de DOOR_WIDTH.
    const partitions = parts(walls, "partition");
    expect(partitions).toHaveLength(2);
    const covered = partitions.reduce((sum, p) => sum + p.size[2], 0);
    expect(covered).toBeCloseTo(CELL_DEPTH * 1.5 - DOOR_WIDTH);
  });

  it("un bureau standard n'a aucune baie vitrée", () => {
    const standardOnly = computeFloorPlan([input("a", 0, 0)]);
    const all = [...buildWallPrimitives(standardOnly), ...buildCeoDecorPrimitives(standardOnly)];
    expect(parts(all, "bay-glass")).toHaveLength(0);
  });
});

describe("bureau du CEO : mobilier (#89)", () => {
  const furniture = buildFurniturePrimitives(ceo);
  const names = new Set(furniture.map((p) => p.part));

  it("canapé, table basse, fauteuils, plantes, tapis et écran mural", () => {
    for (const part of ["sofa-base", "coffee-table-top", "armchair-seat", "plant-pot", "rug"]) {
      expect(names, part).toContain(part);
    }
    expect(names).toContain("wall-screen-panel");
  });

  it("le bureau design (plus large qu'un bureau standard) et son fauteuil sont dans les postes", () => {
    const scene = buildScenePrimitives(plan, null);
    const top = scene.find((p) => p.part === "ceo-desk-top");
    expect(top).toBeDefined();
    expect(top!.size[0]).toBeGreaterThan(2.4);
    expect(scene.some((p) => p.part === "ceo-chair-back")).toBe(true);
    // Un seul bureau design dans la scène.
    expect(parts(scene, "ceo-desk-top")).toHaveLength(1);
  });

  it("les chiffres de l'écran mural suivent le nombre de tâches réparties", () => {
    const with3 = buildCeoScreenDigits(plan, 3);
    const with8 = buildCeoScreenDigits(plan, 8);
    expect(with3).toHaveLength(5);
    expect(with8).toHaveLength(7);
    expect(with3.every((p) => p.emissive && p.part === "screen-digit")).toBe(true);
  });

  it("les chiffres ne sont dans aucun lot instancié partagé : leur changement ne le reconstruit pas", () => {
    expect(parts(buildScenePrimitives(plan, null), "screen-digit")).toHaveLength(0);
    expect(parts(buildCeoDecorPrimitives(plan), "screen-digit")).toHaveLength(0);
  });

  it("sans bureau du CEO, aucun chiffre", () => {
    expect(buildCeoScreenDigits(computeFloorPlan([input("a", 0, 0)]), 5)).toEqual([]);
  });

  it("le plateau du bureau design a l'emprise du domaine (3,2 × 1,3)", () => {
    const top = buildScenePrimitives(plan, null).find((p) => p.part === "ceo-desk-top")!;
    expect(CEO_DESK_FOOTPRINT).toEqual({ width: 3.2, depth: 1.3 });
    expect(top.size[0]).toBeCloseTo(CEO_DESK_FOOTPRINT.width);
    expect(top.size[2]).toBeCloseTo(CEO_DESK_FOOTPRINT.depth);
  });

  it("sans voisine à l'ouest l'écran est un écran sur pied (pas flottant sur une cloison basse)", () => {
    const west = computeFloorPlan([
      input("ceo", 0, 0, "ceo", [ceoOccupant]),
      input("ouest", -1, 0),
    ]);
    const names = new Set(
      buildFurniturePrimitives(west.rooms.find((r) => r.kind === "ceo")!).map((p) => p.part),
    );
    expect(names).toContain("standing-screen-foot");
    expect(names).not.toContain("wall-screen-panel");
  });
});

describe("avatar du CEO : tenue distinctive (#89)", () => {
  it("costume sombre, chemise et cravate : jamais la tenue d'un agent", () => {
    const ceoParts = ceoCharacterParts("#111111");
    const agentParts = agentAvatarParts({
      color: "#e11d48",
      hairColor: "#111111",
      skinColor: "#f2c9a0",
      accessory: "none",
      hairStyle: "short",
    });
    const names = ceoParts.map((p) => p.part);
    for (const part of ["torso", "head", "hair", "tie", "shirt", "arm-left", "arm-right"]) {
      expect(names, part).toContain(part);
    }
    const jacket = ceoParts.find((p) => p.part === "torso")!;
    expect(jacket.color).not.toBe("#e11d48");
    expect(ceoParts.some((p) => p.part === "tie")).toBe(true);
    expect(agentParts.some((p) => p.part === "tie")).toBe(false);
  });

  it("n'est pas dessiné par les instances : il est animé à part (comme les agents depuis #8)", () => {
    const scene = buildScenePrimitives(plan, null);
    expect(scene.filter((p) => p.owner === "ceo-agent")).toHaveLength(0);
    expect(scene.filter((p) => p.owner === "a1")).toHaveLength(0);
  });
});
