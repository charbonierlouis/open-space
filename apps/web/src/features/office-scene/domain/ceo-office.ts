import {
  AMBIANCE_STYLES,
  FURNITURE_CATALOG,
  anchorFurnitureToWalls,
  type AmbianceStyle,
  type FurnitureItem,
  type RoomAmbiance,
} from "./ambiance-furniture";
import { CEO_ROOM_SCALE, CELL_DEPTH, type Footprint } from "./building-grid";
import { BREAK_ROOM_FURNITURE, BREAK_ROOM_STYLE } from "./break-room";
import type { RoomDimensions, RoomKind } from "./room";

export { CEO_ROOM_SCALE };

/**
 * Bureau du CEO (#89) : la pièce d'honneur, 1,5 fois plus grande qu'un bureau standard, à l'ambiance
 * fixe et moderne (ni choisie ni modifiable, quelle que soit l'ambiance stockée) : sol en bois clair,
 * grandes baies vitrées sur la ville, bureau design, coin salon, plantes et écran mural.
 */
export const CEO_STYLE: AmbianceStyle = {
  floor: { pattern: "planks", colors: ["#765540", "#6a4a38"] },
  wallColor: "#8d97ad",
  baseboardColor: "#e4ddcc",
  windows: false,
  wallNeon: null,
  glassBays: true,
};

/** Poste du CEO, relatif au centre de la pièce : son bureau design, tourné comme les autres postes. */
export const CEO_DESK = { x: 0, z: -4.4 } as const;

/** Plateau du bureau design : partagé par le modèle 3D et l'emprise utilisée par les tests de mobilier. */
export const CEO_DESK_FOOTPRINT = { width: 3.2, depth: 1.3 } as const;

/** Recul du fauteuil derrière le plateau (dossier compris) et marge pour s'y asseoir. */
const CEO_CHAIR_REACH = 1.6;

/**
 * Emprise du poste du CEO (plateau et fauteuil), relative au centre de la pièce. Au cap des postes
 * (`DESK_ROTATION`), la largeur du plateau court le long de Z et le fauteuil recule vers -X.
 */
export function ceoDeskFootprint(): Footprint {
  return {
    minX: CEO_DESK.x - CEO_CHAIR_REACH,
    maxX: CEO_DESK.x + CEO_DESK_FOOTPRINT.depth / 2,
    minZ: CEO_DESK.z - CEO_DESK_FOOTPRINT.width / 2,
    maxZ: CEO_DESK.z + CEO_DESK_FOOTPRINT.width / 2,
  };
}

/** Épaisseur du cadre de l'écran mural (accroché ou sur pied) : les chiffres se posent sur sa face. */
export const CEO_SCREEN_THICKNESS = 0.3;

/**
 * Baies vitrées du mur ouest, en z relatif au centre de la pièce : la moitié nord seulement, le reste du
 * mur porte l'écran mural (au moins 0,5 m d'écart, vérifié par les tests).
 */
export const CEO_WEST_BAYS = (() => {
  const depth = CELL_DEPTH * CEO_ROOM_SCALE;
  return { minZ: -depth / 2 + 1.4, maxZ: -depth / 2 + 1.4 + depth * 0.5 };
})();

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

/**
 * Mobilier fixe du bureau du CEO, relatif au centre de la pièce (21 × 17,4) : tapis sous le bureau, coin
 * salon face à l'écran mural (canapé, table basse, deux fauteuils), plantes dans les angles. Posé hors
 * des portes (milieu des quatre côtés) et du bureau, vérifié par les tests.
 */
const CEO_FURNITURE_WITHOUT_SCREEN: readonly FurnitureItem[] = [
  {
    kind: "rug",
    x: 0,
    z: -3.6,
    width: 6.4,
    depth: 3.6,
    rotationY: 0,
    color: "#c9a227",
    accent: "#222e4f",
  },
  {
    kind: "rug",
    x: -5.6,
    z: 4.6,
    width: 5.4,
    depth: 4.6,
    rotationY: 0,
    color: "#8d97ad",
    accent: "#3d4763",
  },
  // Canapé face à l'écran (vers -X), table basse au centre, fauteuils de part et d'autre.
  {
    kind: "sofa",
    x: -3,
    z: 4.6,
    width: 3.2,
    depth: 1,
    rotationY: -Math.PI / 2,
    color: "#7a4a30",
  },
  { kind: "coffee-table", x: -5.6, z: 4.6, width: 1, depth: 2, rotationY: 0 },
  {
    kind: "armchair",
    x: -5.6,
    z: 7.2,
    width: 1.1,
    depth: 1.1,
    rotationY: Math.PI,
    color: "#8a5a3f",
  },
  { kind: "armchair", x: -5.6, z: 2, width: 1.1, depth: 1.1, rotationY: 0, color: "#8a5a3f" },
  plant(-9.8, -8),
  plant(9.8, -8),
  plant(9.8, 8),
  plant(-9.8, 8),
  plant(-3.4, -8),
  plant(3.4, -8),
  plant(9.8, 3.4),
  lamp(-5.2, -7.9),
  lamp(5.2, -7.9),
];

/** Écran mural du côté ouest, tourné vers +X (accroché au mur : la pièce entière le voit). */
const WALL_SCREEN: FurnitureItem = {
  kind: "wall-screen",
  x: -10.2,
  z: 4.6,
  width: 4.4,
  depth: CEO_SCREEN_THICKNESS,
  rotationY: Math.PI / 2,
};
/** Sans mur ouest (une voisine, donc une cloison basse) : le même écran, sur pied, devant la cloison. */
const STANDING_SCREEN: FurnitureItem = {
  kind: "standing-screen",
  x: -9.3,
  z: 4.6,
  width: 4.4,
  depth: 0.5,
  rotationY: Math.PI / 2,
};

/** Mobilier fixe du bureau du CEO, écran accroché au mur ouest. */
export const CEO_FURNITURE: readonly FurnitureItem[] = [
  ...CEO_FURNITURE_WITHOUT_SCREEN,
  WALL_SCREEN,
];
const CEO_FURNITURE_STANDING: readonly FurnitureItem[] = [
  ...CEO_FURNITURE_WITHOUT_SCREEN,
  STANDING_SCREEN,
];

/** Habillage d'une pièce : fixe pour le bureau du CEO et la salle de pause, selon l'ambiance choisie sinon. */
export function roomStyleOf(room: { kind: RoomKind; ambiance: RoomAmbiance }): AmbianceStyle {
  if (room.kind === "break") return BREAK_ROOM_STYLE;
  return room.kind === "ceo" ? CEO_STYLE : AMBIANCE_STYLES[room.ambiance];
}

/**
 * Mobilier d'une pièce : fixe pour le bureau du CEO (écran sur pied s'il n'a pas de mur ouest,
 * `backWalls.west` faux) et la salle de pause (#250), celui de l'ambiance sinon, adossé aux murs si la pièce est élargie (`room`).
 */
export function roomFurnitureOf(room: {
  kind: RoomKind;
  ambiance: RoomAmbiance;
  room?: Pick<RoomDimensions, "width" | "depth">;
  backWalls?: { north: boolean; west: boolean };
}): readonly FurnitureItem[] {
  if (room.kind === "ceo") {
    return room.backWalls?.west === false ? CEO_FURNITURE_STANDING : CEO_FURNITURE;
  }
  const catalogue = room.kind === "break" ? BREAK_ROOM_FURNITURE : FURNITURE_CATALOG[room.ambiance];
  return room.room ? anchorFurnitureToWalls(catalogue, room.room) : catalogue;
}
