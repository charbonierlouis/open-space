import { describe, expect, it } from "vitest";
import {
  AMBIANCE_STYLES,
  DEFAULT_ROOM_AMBIANCE,
  FURNITURE_CATALOG,
  ROOM_AMBIANCES,
  furnitureFootprint,
  workstationFootprint,
} from "./ambiance-furniture";
import { CELL_DEPTH, CELL_WIDTH, doorZones } from "./building-grid";
import type { Footprint } from "./building-grid";
import { computeOfficeLayout } from "./office-layout";

const overlaps = (a: Footprint, b: Footprint) =>
  a.minX < b.maxX - 1e-9 &&
  a.maxX > b.minX + 1e-9 &&
  a.minZ < b.maxZ - 1e-9 &&
  a.maxZ > b.minZ + 1e-9;

describe("ambiances : liste fermée alignée sur Organisation (#42)", () => {
  it("light_wood, gaming, garden, carpet ; parquet clair par défaut", () => {
    expect([...ROOM_AMBIANCES]).toEqual(["light_wood", "gaming", "garden", "carpet"]);
    expect(DEFAULT_ROOM_AMBIANCE).toBe("light_wood");
  });
});

describe("catalogue de mobilier par ambiance (données pures)", () => {
  for (const ambiance of ROOM_AMBIANCES) {
    describe(ambiance, () => {
      const items = FURNITURE_CATALOG[ambiance];

      it("a du mobilier", () => {
        expect(items.length).toBeGreaterThan(0);
      });

      it("reste dans la cellule, à l'écart des murs", () => {
        for (const item of items) {
          const fp = furnitureFootprint(item);
          expect(fp.minX, item.kind).toBeGreaterThanOrEqual(-CELL_WIDTH / 2 + 0.15);
          expect(fp.maxX, item.kind).toBeLessThanOrEqual(CELL_WIDTH / 2 - 0.15);
          expect(fp.minZ, item.kind).toBeGreaterThanOrEqual(-CELL_DEPTH / 2 + 0.15);
          expect(fp.maxZ, item.kind).toBeLessThanOrEqual(CELL_DEPTH / 2 - 0.15);
        }
      });

      it("ne chevauche aucun poste, quel que soit le nombre de places (3 à 6)", () => {
        for (const seats of [3, 4, 5, 6]) {
          const stations = computeOfficeLayout({ seats }).workstations.map(workstationFootprint);
          for (const item of items) {
            for (const station of stations) {
              expect(overlaps(furnitureFootprint(item), station), `${item.kind} / ${seats}`).toBe(
                false,
              );
            }
          }
        }
      });

      it("ne bouche aucune porte (les quatre côtés, centrés)", () => {
        for (const zone of Object.values(doorZones())) {
          for (const item of items) {
            expect(overlaps(furnitureFootprint(item), zone), item.kind).toBe(false);
          }
        }
      });

      it("ne superpose pas deux meubles", () => {
        for (let i = 0; i < items.length; i += 1) {
          for (let j = i + 1; j < items.length; j += 1) {
            expect(overlaps(furnitureFootprint(items[i]!), furnitureFootprint(items[j]!))).toBe(
              false,
            );
          }
        }
      });
    });
  }

  it("chaque ambiance a son mobilier propre", () => {
    const kinds = (a: (typeof ROOM_AMBIANCES)[number]) =>
      new Set(FURNITURE_CATALOG[a].map((i) => i.kind));
    expect(kinds("light_wood")).toContain("plant");
    for (const kind of ["arcade", "neon-post", "sofa", "rug"])
      expect(kinds("gaming")).toContain(kind);
    expect(kinds("garden")).toContain("bench");
    for (const kind of ["whiteboard", "bookshelf"]) expect(kinds("carpet")).toContain(kind);
    expect(kinds("light_wood")).not.toContain("arcade");
    expect(kinds("carpet")).not.toContain("neon-post");
    expect(kinds("garden")).not.toContain("whiteboard");
  });

  it("la salle jardin a beaucoup plus de plantes que les autres", () => {
    const plants = (a: (typeof ROOM_AMBIANCES)[number]) =>
      FURNITURE_CATALOG[a].filter((i) => i.kind === "plant").length;
    expect(plants("garden")).toBeGreaterThanOrEqual(8);
    expect(plants("garden")).toBeGreaterThan(plants("light_wood"));
    expect(plants("garden")).toBeGreaterThan(plants("carpet"));
  });
});

describe("styles d'ambiance : sol, murs, fenêtres, plinthes", () => {
  it("chaque ambiance a un sol et des murs distincts", () => {
    const floors = ROOM_AMBIANCES.map((a) => AMBIANCE_STYLES[a].floor.colors.join());
    const walls = ROOM_AMBIANCES.map((a) => AMBIANCE_STYLES[a].wallColor);
    expect(new Set(floors).size).toBe(4);
    expect(new Set(walls).size).toBe(4);
  });

  it("motifs de sol : parquet (lames), moquette (uni), carrelage (damier), sol sombre (damier)", () => {
    expect(AMBIANCE_STYLES.light_wood.floor.pattern).toBe("planks");
    expect(AMBIANCE_STYLES.carpet.floor.pattern).toBe("plain");
    expect(AMBIANCE_STYLES.garden.floor.pattern).toBe("tiles");
    expect(AMBIANCE_STYLES.gaming.floor.pattern).toBe("tiles");
  });

  it("fenêtres sur les ambiances lumineuses, néons de mur seulement pour le gaming", () => {
    expect(AMBIANCE_STYLES.light_wood.windows).toBe(true);
    expect(AMBIANCE_STYLES.gaming.windows).toBe(false);
    expect(AMBIANCE_STYLES.gaming.wallNeon).not.toBeNull();
    for (const a of ["light_wood", "garden", "carpet"] as const) {
      expect(AMBIANCE_STYLES[a].wallNeon).toBeNull();
    }
  });

  it("le sol du gaming est sombre, celui du jardin est clair", () => {
    const lightness = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return ((n >> 16) + ((n >> 8) & 255) + (n & 255)) / 3;
    };
    expect(lightness(AMBIANCE_STYLES.gaming.floor.colors[0]!)).toBeLessThan(80);
    expect(lightness(AMBIANCE_STYLES.garden.floor.colors[0]!)).toBeGreaterThan(190);
  });
});
