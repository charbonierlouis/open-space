import { describe, expect, it } from "vitest";
import {
  MAX_SLOT_COORDINATE,
  ORIGIN_SLOT,
  adjacentSlots,
  areAdjacent,
  chooseSlot,
  floorSlot,
  freeSlots,
  isSameSlot,
  nearestFreeSlot,
  type FloorSlot,
} from "./floor-slot";

const at = (x: number, y: number): FloorSlot => ({ x, y });

describe("FloorSlot", () => {
  it("la borne des coordonnées est une constante nommée (50)", () => {
    expect(MAX_SLOT_COORDINATE).toBe(50);
    expect(ORIGIN_SLOT).toEqual({ x: 0, y: 0 });
  });

  it("crée un emplacement à coordonnées entières, bornes comprises", () => {
    expect(floorSlot(3, -4)).toEqual({ ok: true, value: { x: 3, y: -4 } });
    expect(floorSlot(50, -50)).toEqual({ ok: true, value: { x: 50, y: -50 } });
  });

  it.each([
    ["x non entier", 1.5, 0],
    ["y non entier", 0, 0.1],
    ["x NaN", Number.NaN, 0],
    ["y infini", 0, Number.POSITIVE_INFINITY],
    ["x au-dessus de la borne", 51, 0],
    ["y sous la borne", 0, -51],
  ])("refuse : %s", (_name, x, y) => {
    expect(floorSlot(x, y)).toMatchObject({ ok: false, error: { code: "invalid", field: "slot" } });
  });

  it("normalise -0 en 0", () => {
    const result = floorSlot(-0, -0);
    expect(result.ok && Object.is(result.value.x, 0) && Object.is(result.value.y, 0)).toBe(true);
  });

  it("compare deux emplacements par valeur", () => {
    expect(isSameSlot(at(1, 2), at(1, 2))).toBe(true);
    expect(isSameSlot(at(1, 2), at(2, 1))).toBe(false);
  });

  it("voisinage à 4 : côté commun seulement (pas de diagonale)", () => {
    expect(areAdjacent(at(0, 0), at(1, 0))).toBe(true);
    expect(areAdjacent(at(0, 0), at(0, -1))).toBe(true);
    expect(areAdjacent(at(0, 0), at(1, 1))).toBe(false);
    expect(areAdjacent(at(0, 0), at(2, 0))).toBe(false);
    expect(areAdjacent(at(0, 0), at(0, 0))).toBe(false);
  });

  it("liste les quatre voisins d'une cellule", () => {
    expect(adjacentSlots(at(0, 0))).toEqual(
      expect.arrayContaining([at(1, 0), at(-1, 0), at(0, 1), at(0, -1)]),
    );
    expect(adjacentSlots(at(0, 0))).toHaveLength(4);
  });
});

describe("freeSlots (cellules voisines non occupées)", () => {
  it("ordre : distance de Manhattan à l'origine, puis y, puis x (étage compact)", () => {
    expect(freeSlots([at(0, 0), at(0, -1)])).toEqual([
      at(-1, 0),
      at(1, 0),
      at(0, 1),
      at(0, -2),
      at(-1, -1),
      at(1, -1),
    ]);
  });

  it("les créations successives sans demande forment un étage compact, pas une colonne", () => {
    const occupied: FloorSlot[] = [];
    for (let i = 0; i < 5; i += 1) {
      const next = chooseSlot(occupied);
      if (!next.ok) throw new Error("emplacement attendu");
      occupied.push(next.value);
    }
    expect(occupied).toEqual([at(0, 0), at(0, -1), at(-1, 0), at(1, 0), at(0, 1)]);
  });

  it("étage vide : seule l'origine est libre (le tout premier bureau)", () => {
    expect(freeSlots([])).toEqual([at(0, 0)]);
  });

  it("un bureau : ses quatre voisins (même distance), triés par y puis x", () => {
    expect(freeSlots([at(0, 0)])).toEqual([at(0, -1), at(-1, 0), at(1, 0), at(0, 1)]);
  });

  it("exclut les cellules occupées et ne répète pas une cellule voisine de deux bureaux", () => {
    const slots = freeSlots([at(0, 0), at(1, 0)]);
    expect(slots).toEqual([at(0, -1), at(-1, 0), at(0, 1), at(1, -1), at(2, 0), at(1, 1)]);
    expect(slots).toHaveLength(6);
  });

  it("ne dépend pas de l'ordre des bureaux", () => {
    expect(freeSlots([at(1, 0), at(0, 0)])).toEqual(freeSlots([at(0, 0), at(1, 0)]));
  });

  it("reste dans les bornes de l'étage", () => {
    const slots = freeSlots([at(50, 50)]);
    expect(slots).toEqual([at(50, 49), at(49, 50)]);
  });

  it("ne modifie pas son entrée", () => {
    const occupied = [at(1, 0), at(0, 0)];
    freeSlots(occupied);
    expect(occupied).toEqual([at(1, 0), at(0, 0)]);
  });
});

describe("nearestFreeSlot (emplacement libre le plus proche d'une cellule)", () => {
  it("renvoie l'emplacement libre le plus proche de la cible, la cible exclue", () => {
    // (0,0) et (1,0) occupés ; la cible (1,0) est prise : (1,-1) et (1,1) sont à distance 1.
    expect(nearestFreeSlot([at(0, 0), at(1, 0)], at(1, 0))).toEqual(at(1, -1));
  });

  it("choisit le plus proche de la cible et non de l'origine", () => {
    const occupied = [at(0, 0), at(1, 0), at(2, 0), at(3, 0)];
    expect(nearestFreeSlot(occupied, at(3, 0))).toEqual(at(3, -1));
  });

  it("ne renvoie jamais la cible, même libre (état périmé)", () => {
    expect(nearestFreeSlot([at(0, 0)], at(0, -1))).toEqual(at(-1, 0));
  });

  it("étage vide : l'origine ; cible = seule cellule libre : null", () => {
    expect(nearestFreeSlot([], at(4, 4))).toEqual(at(0, 0));
    expect(nearestFreeSlot([], at(0, 0))).toBeNull();
  });
});

describe("chooseSlot (emplacement d'un nouveau bureau)", () => {
  it("sans demande : le premier emplacement libre (origine pour le premier bureau)", () => {
    expect(chooseSlot([])).toEqual({ ok: true, value: at(0, 0) });
    expect(chooseSlot([at(0, 0)])).toEqual({ ok: true, value: at(0, -1) });
  });

  it("accepte un emplacement libre voisin d'une pièce existante", () => {
    expect(chooseSlot([at(0, 0)], at(1, 0))).toEqual({ ok: true, value: at(1, 0) });
  });

  it("refuse un emplacement déjà pris (slot_taken)", () => {
    expect(chooseSlot([at(0, 0), at(1, 0)], at(1, 0))).toMatchObject({
      ok: false,
      error: { code: "slot_taken" },
    });
  });

  it("refuse un emplacement non voisin (slot_not_adjacent)", () => {
    expect(chooseSlot([at(0, 0)], at(2, 0))).toMatchObject({
      ok: false,
      error: { code: "slot_not_adjacent" },
    });
    expect(chooseSlot([at(0, 0)], at(1, 1))).toMatchObject({
      ok: false,
      error: { code: "slot_not_adjacent" },
    });
  });

  it("le premier bureau doit être à l'origine", () => {
    expect(chooseSlot([], at(0, 0))).toEqual({ ok: true, value: at(0, 0) });
    expect(chooseSlot([], at(3, 3))).toMatchObject({
      ok: false,
      error: { code: "slot_not_adjacent" },
    });
  });

  it("sans demande et étage plein : floor_full (pas slot_not_adjacent), message clair", () => {
    const full: FloorSlot[] = [];
    for (let x = -MAX_SLOT_COORDINATE; x <= MAX_SLOT_COORDINATE; x += 1) {
      for (let y = -MAX_SLOT_COORDINATE; y <= MAX_SLOT_COORDINATE; y += 1) full.push(at(x, y));
    }
    const result = chooseSlot(full);
    expect(result).toMatchObject({ ok: false, error: { code: "floor_full" } });
    if (!result.ok) expect(result.error.message).toMatch(/étage.*plein|plus aucun emplacement/i);
  });

  it("refuse un emplacement hors de l'étage (invalid)", () => {
    expect(chooseSlot([at(50, 0)], at(51, 0))).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "slot" },
    });
  });
});
