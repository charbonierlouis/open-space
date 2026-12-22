import { furnitureFootprint, type FurnitureItem } from "./ambiance-furniture";
import { DOOR_WIDTH, doorZones, type Footprint } from "./building-grid";

/** Où se tient un agent en pause, et vers où il regarde ; relatif au centre de la pièce. */
export interface StandingPlace {
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
}

/** Coin café d'une pièce (#344) : le comptoir, la zone d'attente devant lui, et ses deux places. */
export interface CoffeeCorner {
  readonly counter: FurnitureItem;
  readonly waiting: Footprint;
  readonly places: readonly StandingPlace[];
}

export const COUNTER_WIDTH = 2.4;
export const COUNTER_DEPTH = 0.7;
export const COUNTER_HEIGHT = 1;
/** Profondeur de la zone d'attente (le tapis devant le comptoir). */
export const WAITING_DEPTH = 1.4;
const WALL_GAP = 0.15;
/** Du centre du comptoir à l'endroit où l'on se tient. */
const PLACE_DISTANCE = COUNTER_DEPTH / 2 + 0.5;
/** Demi-écart entre les deux places. */
const PLACE_SPREAD = 0.55;
/** Première position le long d'un mur : juste après la zone de dégagement de la porte. */
const FIRST_OFFSET = DOOR_WIDTH / 2 + 0.3 + COUNTER_WIDTH / 2 + 0.01;
const SLIDE = 0.2;

const overlaps = (a: Footprint, b: Footprint): boolean =>
  a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;

type Wall = "north" | "east" | "west";

/** Candidats, dans l'ordre (maquette) : mur nord côté est puis ouest, mur est, mur ouest. */
const CANDIDATES: readonly { wall: Wall; direction: 1 | -1 }[] = [
  { wall: "north", direction: 1 },
  { wall: "north", direction: -1 },
  { wall: "east", direction: -1 },
  { wall: "east", direction: 1 },
  { wall: "west", direction: -1 },
  { wall: "west", direction: 1 },
];

/** Vers l'intérieur de la pièce, depuis chaque mur ; `rotationY` du comptoir : sa face avant. */
const WALLS: Record<Wall, { inward: { x: number; z: number }; rotationY: number }> = {
  north: { inward: { x: 0, z: 1 }, rotationY: 0 },
  east: { inward: { x: -1, z: 0 }, rotationY: -Math.PI / 2 },
  west: { inward: { x: 1, z: 0 }, rotationY: Math.PI / 2 },
};

function cornerAt(
  wall: Wall,
  along: number,
  dimensions: { width: number; depth: number },
): CoffeeCorner {
  const { inward, rotationY } = WALLS[wall];
  const half = wall === "north" ? dimensions.depth / 2 : dimensions.width / 2;
  const toWall = half - WALL_GAP - COUNTER_DEPTH / 2;
  const alongX = wall === "north" ? along : 0;
  const alongZ = wall === "north" ? 0 : along;
  /** Point à `distance` du centre du comptoir vers la pièce, décalé de `side` le long du mur. */
  const at = (distance: number, side = 0) => ({
    x: alongX + inward.x * (distance - toWall) + (wall === "north" ? side : 0),
    z: alongZ + inward.z * (distance - toWall) + (wall === "north" ? 0 : side),
  });
  const near = at(COUNTER_DEPTH / 2, -COUNTER_WIDTH / 2);
  const far = at(COUNTER_DEPTH / 2 + WAITING_DEPTH, COUNTER_WIDTH / 2);
  return {
    counter: {
      kind: "coffee-counter",
      ...at(0),
      width: COUNTER_WIDTH,
      depth: COUNTER_DEPTH,
      rotationY,
    },
    waiting: {
      minX: Math.min(near.x, far.x),
      maxX: Math.max(near.x, far.x),
      minZ: Math.min(near.z, far.z),
      maxZ: Math.max(near.z, far.z),
    },
    // Le comptoir regarde la pièce (+Z local), l'agent regarde le comptoir (son avant est -Z).
    places: [-PLACE_SPREAD, PLACE_SPREAD].map((side) => ({
      ...at(PLACE_DISTANCE, side),
      rotationY,
    })),
  };
}

/**
 * Emplacement du coin café d'une pièce : le premier, le long des murs, dont le comptoir et la zone
 * d'attente ne chevauchent ni poste, ni meuble, ni porte. `null` si aucun ne convient : la pièce n'a
 * alors pas de coin café et ses agents n'y prennent pas de pause (repli de #344). Fonction pure ;
 * toutes les emprises sont relatives au centre de la pièce.
 */
export function findCoffeeCorner(room: {
  dimensions: { width: number; depth: number };
  furniture: readonly FurnitureItem[];
  stations: readonly Footprint[];
}): CoffeeCorner | null {
  const { dimensions } = room;
  const obstacles = [
    ...room.stations,
    ...room.furniture.map(furnitureFootprint),
    ...Object.values(doorZones(dimensions)),
  ];
  const isFree = (area: Footprint) => !obstacles.some((obstacle) => overlaps(area, obstacle));
  for (const { wall, direction } of CANDIDATES) {
    const wallLength = wall === "north" ? dimensions.width : dimensions.depth;
    const last = wallLength / 2 - WALL_GAP - COUNTER_WIDTH / 2;
    for (let offset = FIRST_OFFSET; offset <= last; offset += SLIDE) {
      const corner = cornerAt(wall, direction * offset, dimensions);
      if (isFree(furnitureFootprint(corner.counter)) && isFree(corner.waiting)) return corner;
    }
  }
  return null;
}
