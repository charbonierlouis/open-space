import {
  AMBIANCE_STYLES,
  FURNITURE_CATALOG,
  type AmbianceStyle,
  type FurnitureItem,
  type RoomAmbiance,
} from "./ambiance-furniture";
import { CEO_ROOM_SCALE } from "./building-grid";
import type { RoomKind } from "./room";

export { CEO_ROOM_SCALE };

/**
 * Bureau du CEO (#89) : la pièce d'honneur, 1,5 fois plus grande qu'un bureau standard, à l'ambiance
 * fixe et moderne (ni choisie ni modifiable, quelle que soit l'ambiance stockée) : sol en bois clair,
 * grandes baies vitrées sur la ville, bureau design, coin salon, plantes et écran mural.
 */
export const CEO_STYLE: AmbianceStyle = {
  floor: { pattern: "planks", colors: ["#e8cfa3", "#dfc294"] },
  wallColor: "#e9eef5",
  baseboardColor: "#ffffff",
  windows: false,
  wallNeon: null,
  glassBays: true,
};

/** Poste du CEO, relatif au centre de la pièce : son bureau design, face au mur du fond (les baies). */
export const CEO_DESK = { x: 0, z: -4.4 } as const;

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
export const CEO_FURNITURE: readonly FurnitureItem[] = [
  { kind: "rug", x: 0, z: -3.6, width: 6.4, depth: 3.6, rotationY: 0, color: "#2f3e55" },
  { kind: "rug", x: -5.6, z: 4.6, width: 5.4, depth: 4.6, rotationY: 0, color: "#d9dde5" },
  // Écran mural du côté ouest, tourné vers +X : la pièce entière le voit.
  { kind: "wall-screen", x: -10.2, z: 4.6, width: 4.4, depth: 0.3, rotationY: Math.PI / 2 },
  // Canapé face à l'écran (vers -X), table basse au centre, fauteuils de part et d'autre.
  {
    kind: "sofa",
    x: -3,
    z: 4.6,
    width: 3.2,
    depth: 1,
    rotationY: -Math.PI / 2,
    color: "#3d4a63",
  },
  { kind: "coffee-table", x: -5.6, z: 4.6, width: 1, depth: 2, rotationY: 0 },
  {
    kind: "armchair",
    x: -5.6,
    z: 7.2,
    width: 1.1,
    depth: 1.1,
    rotationY: Math.PI,
    color: "#c9a227",
  },
  { kind: "armchair", x: -5.6, z: 2, width: 1.1, depth: 1.1, rotationY: 0, color: "#c9a227" },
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

/** Habillage d'une pièce : fixe pour le bureau du CEO, selon l'ambiance choisie sinon. */
export function roomStyleOf(room: { kind: RoomKind; ambiance: RoomAmbiance }): AmbianceStyle {
  return room.kind === "ceo" ? CEO_STYLE : AMBIANCE_STYLES[room.ambiance];
}

/** Mobilier d'une pièce : fixe pour le bureau du CEO, celui de l'ambiance sinon. */
export function roomFurnitureOf(room: {
  kind: RoomKind;
  ambiance: RoomAmbiance;
}): readonly FurnitureItem[] {
  return room.kind === "ceo" ? CEO_FURNITURE : FURNITURE_CATALOG[room.ambiance];
}
