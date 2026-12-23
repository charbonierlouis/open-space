import { describe, expect, it } from "vitest";
import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS } from "@open-space/shared/domain";
import {
  MAX_WORKSTATIONS,
  MIN_WORKSTATIONS,
  clampWorkstationCount,
  computeOfficeLayout,
  DESK_ROTATION,
} from "./office-layout";

describe("clampWorkstationCount (hors bornes : on borne, on ne lève pas)", () => {
  it("conserve un nombre de postes dans les bornes", () => {
    expect(MIN_WORKSTATIONS).toBe(3);
    expect(MAX_WORKSTATIONS).toBe(6);
    for (const n of [3, 4, 5, 6]) expect(clampWorkstationCount(n)).toBe(n);
  });

  it("relève au minimum et abaisse au maximum", () => {
    expect(clampWorkstationCount(0)).toBe(3);
    expect(clampWorkstationCount(-4)).toBe(3);
    expect(clampWorkstationCount(12)).toBe(6);
    expect(clampWorkstationCount(Number.POSITIVE_INFINITY)).toBe(6);
  });

  it("arrondit à l'entier inférieur et replie les valeurs non numériques sur le minimum", () => {
    expect(clampWorkstationCount(4.9)).toBe(4);
    expect(clampWorkstationCount(Number.NaN)).toBe(3);
  });
});

describe("computeOfficeLayout", () => {
  it.each([
    [3, 1, 3],
    [4, 2, 2],
    [5, 2, 3],
    [6, 2, 3],
  ])("%i postes : %i rangée(s), jusqu'à %i par rangée", (seats, rows, columns) => {
    const { workstations } = computeOfficeLayout({ seats });
    expect(workstations).toHaveLength(seats);
    const zs = new Set(workstations.map((w) => w.position.z));
    expect(zs.size).toBe(rows);
    const perRow = [...zs].map((z) => workstations.filter((w) => w.position.z === z).length);
    expect(Math.max(...perRow)).toBe(columns);
  });

  it("borne le nombre de postes de la config", () => {
    expect(computeOfficeLayout({ seats: 50 }).workstations).toHaveLength(6);
    expect(computeOfficeLayout({ seats: 1 }).workstations).toHaveLength(3);
  });

  it("donne des identifiants stables et uniques, tous au même cap", () => {
    const { workstations } = computeOfficeLayout({ seats: 6 });
    expect(workstations.map((w) => w.id)).toEqual([
      "workstation-1",
      "workstation-2",
      "workstation-3",
      "workstation-4",
      "workstation-5",
      "workstation-6",
    ]);
    expect(workstations.every((w) => w.rotationY === DESK_ROTATION)).toBe(true);
  });

  it("centre la grille sur l'origine et espace les postes régulièrement", () => {
    const { workstations } = computeOfficeLayout({ seats: 6 });
    const [a, b, c] = workstations;
    expect(a!.position.x).toBeCloseTo(-c!.position.x);
    expect(b!.position.x).toBeCloseTo(0);
    expect(b!.position.x - a!.position.x).toBeCloseTo(c!.position.x - b!.position.x);
    const xs = workstations.map((w) => w.position.x);
    expect(xs.reduce((s, x) => s + x, 0)).toBeCloseTo(0);
    const zs = workstations.map((w) => w.position.z);
    expect(zs.reduce((s, z) => s + z, 0)).toBeCloseTo(0);
  });

  it("centre chaque rangée incomplète", () => {
    const { workstations } = computeOfficeLayout({ seats: 5 });
    const lastRow = workstations.slice(3);
    expect(lastRow[0]!.position.x).toBeCloseTo(-lastRow[1]!.position.x);
  });

  it("n'a jamais deux postes à la même place", () => {
    for (const seats of [3, 4, 5, 6]) {
      const keys = computeOfficeLayout({ seats }).workstations.map(
        (w) => `${w.position.x}:${w.position.z}`,
      );
      expect(new Set(keys).size).toBe(seats);
    }
  });

  it("dérive la pièce du nombre de postes : tous les postes y tiennent avec une marge", () => {
    for (const seats of [3, 4, 5, 6]) {
      const { workstations, room } = computeOfficeLayout({ seats });
      for (const w of workstations) {
        expect(Math.abs(w.position.x)).toBeLessThan(room.width / 2 - 1);
        expect(Math.abs(w.position.z)).toBeLessThan(room.depth / 2 - 1);
      }
      expect(room.wallHeight).toBeGreaterThan(0);
    }
    expect(computeOfficeLayout({ seats: 6 }).room.depth).toBeGreaterThan(
      computeOfficeLayout({ seats: 3 }).room.depth,
    );
  });

  it("n'embarque pas de bornes de caméra (dérivées de la pièce par l'UI)", () => {
    expect(computeOfficeLayout({ seats: 6 })).not.toHaveProperty("camera");
  });
});

describe("bornes alignées sur le domaine Organisation", () => {
  it("les postes affichables sont exactement les places d'un bureau", () => {
    expect(MIN_WORKSTATIONS).toBe(MIN_OFFICE_SEATS);
    expect(MAX_WORKSTATIONS).toBe(MAX_OFFICE_SEATS);
  });
});

describe("orientation des postes (maquette, #390)", () => {
  it("les agents font face à +X, donc au trois quarts face à la caméra", () => {
    for (const station of computeOfficeLayout({ seats: 6 }).workstations) {
      // L'avant d'un personnage est -Z local.
      expect(-Math.sin(station.rotationY)).toBeCloseTo(1);
      expect(-Math.cos(station.rotationY)).toBeCloseTo(0);
    }
  });
});
