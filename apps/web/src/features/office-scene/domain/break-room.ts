import type { AmbianceStyle, FurnitureItem } from "./ambiance-furniture";
import type { StandingPlace } from "./coffee-corner";

/** Nom affiché au-dessus de la salle de pause : fixe, une seule par entreprise (#250). */
export const BREAK_ROOM_NAME = "Salle de pause";

/** « Salon » chaleureux, distinct des quatre ambiances de bureau et non personnalisable (maquette #244). */
export const BREAK_ROOM_STYLE: AmbianceStyle = {
  floor: { pattern: "planks", colors: ["#b98a5b", "#ad7f51"] },
  wallColor: "#f4ecd8",
  baseboardColor: "#ffffff",
  windows: true,
  wallNeon: null,
};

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

/** Distance du centre de chaque canapé à celui de la pièce. */
const SOFA_X = 2.7;

/** Deux canapés face à face autour d'une table basse, plantes et lampes dans les angles. */
export const BREAK_ROOM_FURNITURE: readonly FurnitureItem[] = [
  { kind: "rug", x: 0, z: 0, width: 4, depth: 3.4, rotationY: 0, color: "#c0664f" },
  {
    kind: "sofa",
    x: -SOFA_X,
    z: 0,
    width: 2.8,
    depth: 1,
    rotationY: Math.PI / 2,
    color: "#8b6f5a",
  },
  {
    kind: "sofa",
    x: SOFA_X,
    z: 0,
    width: 2.8,
    depth: 1,
    rotationY: -Math.PI / 2,
    color: "#8b6f5a",
  },
  { kind: "coffee-table", x: 0, z: 0, width: 1, depth: 1.6, rotationY: 0 },
  plant(-6.3, -5.2),
  plant(6.3, -5.2),
  plant(-6.3, 5.2),
  plant(6.3, 5.2),
  lamp(-5, -5.2),
  lamp(5, 5.2),
];

/** Une place assise : devant le canapé (où l'agent arrive debout), puis sur le coussin. */
export interface SofaPlace extends StandingPlace {
  readonly approach: { readonly x: number; readonly z: number };
  /** Hauteur du coussin : le pivot de l'agent assis. */
  readonly seatY: number;
}

const SEAT_Y = 0.64;
/** Écart de l'axe du canapé, vers la table (l'agent est assis au bord). */
const SEAT_INSET = 0.1;
const APPROACH_X = 1.4;
const SEAT_SPREAD = 0.55;

/** Quatre places, autant que le plafond d'agents en pause (règle 5 de #244) ; relatives au centre. */
export const BREAK_ROOM_PLACES: readonly SofaPlace[] = [-1, 1].flatMap((side) =>
  [-SEAT_SPREAD, SEAT_SPREAD].map((z) => ({
    x: side * (SOFA_X - SEAT_INSET),
    z,
    // Tourné vers la table : l'avant d'un personnage est -Z.
    rotationY: (side * Math.PI) / 2,
    approach: { x: side * APPROACH_X, z },
    seatY: SEAT_Y,
  })),
);
