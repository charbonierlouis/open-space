import { CELL_DEPTH, CELL_WIDTH, type Footprint } from "./building-grid";
import type { Workstation } from "./office-layout";

/**
 * Ambiances d'une pièce : liste fermée alignée sur celle d'Organisation (#42). Redéclarée ici car
 * les contextes sont étanches ; la composition dans `src/app` transmet l'identifiant tel quel.
 */
export const ROOM_AMBIANCES = ["light_wood", "gaming", "garden", "carpet"] as const;
export type RoomAmbiance = (typeof ROOM_AMBIANCES)[number];
export const DEFAULT_ROOM_AMBIANCE: RoomAmbiance = "light_wood";

/** Motif du sol : lames (parquet), un seul bloc (moquette), damier (carrelage, sol sombre). */
export type FloorPattern = "planks" | "plain" | "tiles";

/** Habillage d'une ambiance : sol, murs, plinthes, fenêtres et néons de mur. Données pures. */
export interface AmbianceStyle {
  floor: { pattern: FloorPattern; colors: readonly string[] };
  wallColor: string;
  baseboardColor: string;
  /** Fenêtres sur les murs du fond (là où le mur existe). */
  windows: boolean;
  /** Bandeaux lumineux sur les murs du fond (couleur par mur) ; `null` : aucun. */
  wallNeon: { north: string; west: string } | null;
  /** Grandes baies vitrées sur les murs du fond, avec vue sur la ville (bureau du CEO, #89). */
  glassBays?: boolean;
}

export const AMBIANCE_STYLES: Record<RoomAmbiance, AmbianceStyle> = {
  light_wood: {
    floor: { pattern: "planks", colors: ["#d9b27c", "#cfa56d"] },
    wallColor: "#bcd9ee",
    baseboardColor: "#ffffff",
    windows: true,
    wallNeon: null,
  },
  gaming: {
    floor: { pattern: "tiles", colors: ["#2c2548", "#352c58"] },
    wallColor: "#3b3560",
    baseboardColor: "#1b1730",
    windows: false,
    wallNeon: { north: "#ff3df2", west: "#22e1ff" },
  },
  garden: {
    floor: { pattern: "tiles", colors: ["#e9f2df", "#cfe5c4"] },
    wallColor: "#d4ecc9",
    baseboardColor: "#f4f9ef",
    windows: true,
    wallNeon: null,
  },
  carpet: {
    floor: { pattern: "plain", colors: ["#a9bad3"] },
    wallColor: "#f4ecd8",
    baseboardColor: "#ffffff",
    windows: false,
    wallNeon: null,
  },
};

export type FurnitureKind =
  | "plant"
  | "lamp"
  | "arcade"
  | "neon-post"
  | "sofa"
  | "rug"
  | "bench"
  | "whiteboard"
  | "bookshelf"
  // Coin café d'un bureau et de la salle de pause (#244).
  | "coffee-counter"
  // Mobilier du bureau du CEO (#89).
  | "armchair"
  | "coffee-table"
  | "wall-screen"
  | "standing-screen";

/**
 * Meuble placé dans la cellule : `x` / `z` relatifs au centre de la pièce, `width` × `depth`
 * avant rotation. `rotationY` (multiple d'un quart de tour) : 0 = face à +Z, π = face à -Z (vers le
 * fond), π/2 = face à +X.
 */
export interface FurnitureItem {
  kind: FurnitureKind;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
  /** Couleur propre au meuble (néons, canapé…) ; sinon celle du modèle. */
  color?: string;
}

const plant = (x: number, z: number): FurnitureItem => ({
  kind: "plant",
  x,
  z,
  width: 0.8,
  depth: 0.8,
  rotationY: 0,
});
const lamp = (x: number, z: number): FurnitureItem => ({
  kind: "lamp",
  x,
  z,
  width: 0.5,
  depth: 0.5,
  rotationY: 0,
});
const arcade = (x: number, z: number): FurnitureItem => ({
  kind: "arcade",
  x,
  z,
  width: 1,
  depth: 0.9,
  rotationY: 0,
});
const neonPost = (x: number, z: number, color: string): FurnitureItem => ({
  kind: "neon-post",
  x,
  z,
  width: 0.4,
  depth: 0.4,
  rotationY: 0,
  color,
});
const bench = (x: number, z: number): FurnitureItem => ({
  kind: "bench",
  x,
  z,
  width: 2.2,
  depth: 0.8,
  rotationY: Math.PI,
});

const PINK = "#ff3df2";
const CYAN = "#22e1ff";

/**
 * Mobilier propre à chaque ambiance, posé dans les bandes libres de la cellule (autour des postes et
 * hors des portes, vérifié par les tests). Positions relatives au centre de la pièce (14 × 11,6).
 */
export const FURNITURE_CATALOG: Record<RoomAmbiance, readonly FurnitureItem[]> = {
  light_wood: [
    plant(-6.3, -5.2),
    plant(6.3, -5.2),
    plant(-6.3, 5.2),
    plant(6.3, 5.2),
    plant(-6.3, -3.2),
    plant(6.3, 3.2),
    lamp(-5, -5.2),
    lamp(5, -5.2),
  ],
  gaming: [
    arcade(-4.5, -5.1),
    arcade(-3.3, -5.1),
    arcade(4, -5.1),
    neonPost(-6.4, -5.2, PINK),
    neonPost(6.4, -5.2, CYAN),
    neonPost(-6.4, 5.2, CYAN),
    neonPost(6.4, 5.2, PINK),
    { kind: "sofa", x: -3.6, z: 4.7, width: 2.6, depth: 1, rotationY: Math.PI, color: "#6b4fbb" },
    { kind: "rug", x: 3.9, z: 4.5, width: 3.6, depth: 1.8, rotationY: 0, color: "#7a2fd0" },
  ],
  garden: [
    plant(-6.3, -5.2),
    plant(6.3, -5.2),
    plant(-6.3, 5.2),
    plant(6.3, 5.2),
    plant(-4.8, -5.2),
    plant(-3.4, -5.2),
    // Le mur du fond, côté est, est laissé au coin café (#344).
    plant(6.3, -4.1),
    plant(4.8, -5.2),
    plant(-6.3, -3),
    plant(6.3, -3),
    plant(-6.3, 3),
    plant(6.3, 3),
    bench(-3.4, 4.9),
    bench(3.4, 4.9),
  ],
  carpet: [
    { kind: "whiteboard", x: -3.5, z: -5.2, width: 2.6, depth: 0.5, rotationY: 0 },
    { kind: "bookshelf", x: 3.6, z: -5.3, width: 2.4, depth: 0.6, rotationY: 0 },
    { kind: "bookshelf", x: -6.5, z: -3.2, width: 2, depth: 0.6, rotationY: Math.PI / 2 },
    plant(-6.3, 5.2),
    plant(6.3, 5.2),
    plant(6.3, -5.2),
    { kind: "rug", x: -3.8, z: 4.5, width: 4, depth: 1.8, rotationY: 0, color: "#d98a6c" },
  ],
};

const isQuarterTurn = (rotationY: number) => Math.abs(Math.sin(rotationY)) > 0.5;

/** Emprise au sol du meuble, alignée sur les axes (relative au centre de la pièce). */
export function furnitureFootprint(item: FurnitureItem): Footprint {
  const width = isQuarterTurn(item.rotationY) ? item.depth : item.width;
  const depth = isQuarterTurn(item.rotationY) ? item.width : item.depth;
  return {
    minX: item.x - width / 2,
    maxX: item.x + width / 2,
    minZ: item.z - depth / 2,
    maxZ: item.z + depth / 2,
  };
}

/** Emprise d'un poste (bureau, écran, chaise et son recul), relative au centre de la pièce. */
export function workstationFootprint(workstation: Workstation): Footprint {
  const corners: [number, number][] = [
    [-0.95, -0.5],
    [0.95, -0.5],
    [-0.95, 1.6],
    [0.95, 1.6],
  ];
  const cos = Math.cos(workstation.rotationY);
  const sin = Math.sin(workstation.rotationY);
  const xs = corners.map(([x, z]) => workstation.position.x + x * cos + z * sin);
  const zs = corners.map(([x, z]) => workstation.position.z - x * sin + z * cos);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

/** Distance au mur (dans la cellule standard) en dessous de laquelle un meuble est considéré adossé. */
const WALL_ANCHOR_RANGE = 1;

/**
 * Mobilier d'une pièce plus grande que la cellule standard (voisine du bureau du CEO, #89) : un meuble
 * à moins d'1 m d'un mur dans la cellule standard suit ce mur (décalage de la moitié de
 * l'agrandissement, du côté où il se trouve, sur chaque axe) au lieu de flotter. Les autres restent au
 * centre, groupés avec les postes. Taille standard : le catalogue lui-même.
 */
export function anchorFurnitureToWalls(
  items: readonly FurnitureItem[],
  dimensions: { width: number; depth: number },
): readonly FurnitureItem[] {
  const shiftX = (dimensions.width - CELL_WIDTH) / 2;
  const shiftZ = (dimensions.depth - CELL_DEPTH) / 2;
  if (shiftX === 0 && shiftZ === 0) return items;
  return items.map((item) => {
    const fp = furnitureFootprint(item);
    const nearX = Math.min(fp.minX + CELL_WIDTH / 2, CELL_WIDTH / 2 - fp.maxX) < WALL_ANCHOR_RANGE;
    const nearZ = Math.min(fp.minZ + CELL_DEPTH / 2, CELL_DEPTH / 2 - fp.maxZ) < WALL_ANCHOR_RANGE;
    return {
      ...item,
      x: nearX ? item.x + Math.sign(item.x) * shiftX : item.x,
      z: nearZ ? item.z + Math.sign(item.z) * shiftZ : item.z,
    };
  });
}
