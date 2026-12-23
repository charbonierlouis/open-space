import {
  AMBIANCE_STYLES,
  DEFAULT_ROOM_AMBIANCE,
  type DeskStyle,
  type RoomAmbiance,
} from "../domain/ambiance-furniture";
import { CEO_DESK_FOOTPRINT } from "../domain/ceo-office";
import { CHAIR_OFFSET_Z } from "../domain/characters";
import type { Workstation } from "../domain/office-layout";
import { placeParts, shade, type LocalPart, type Primitive } from "./primitives";

const METAL = "#6b7280";
const DARK = "#2a2e3a";
const PAPER = "#f4f1e8";

/** Chaise à roulettes : assise, dossier, accoudoirs, vérin, piètement. */
function chairParts(color: string): LocalPart[] {
  return [
    { part: "chair-seat", offset: [0, 0.48, CHAIR_OFFSET_Z], size: [0.56, 0.12, 0.54], color },
    {
      part: "chair-back",
      offset: [0, 0.94, 1.22],
      size: [0.58, 0.66, 0.1],
      color: shade(color, 0.85),
    },
    { part: "chair-back-pad", offset: [0, 0.96, 1.16], size: [0.46, 0.52, 0.04], color },
    { part: "chair-back-bar", offset: [0, 0.58, 1.22], size: [0.1, 0.16, 0.06], color: DARK },
    ...[-0.31, 0.31].map((x): LocalPart => ({
      part: "chair-arm",
      offset: [x, 0.68, CHAIR_OFFSET_Z + 0.02],
      size: [0.07, 0.05, 0.36],
      color: DARK,
    })),
    {
      part: "chair-pole",
      offset: [0, 0.26, CHAIR_OFFSET_Z],
      size: [0.08, 0.36, 0.08],
      color: METAL,
    },
    {
      part: "chair-base",
      offset: [0, 0.09, CHAIR_OFFSET_Z],
      size: [0.62, 0.05, 0.08],
      color: DARK,
    },
    {
      part: "chair-base",
      offset: [0, 0.09, CHAIR_OFFSET_Z],
      size: [0.08, 0.05, 0.62],
      color: DARK,
    },
    ...[
      [-0.3, 0],
      [0.3, 0],
      [0, -0.3],
      [0, 0.3],
    ].map(([x, z]): LocalPart => ({
      part: "chair-wheel",
      shape: "cylinder",
      offset: [x!, 0.045, CHAIR_OFFSET_Z + z!],
      size: [0.09, 0.09, 0.09],
      color: DARK,
    })),
  ];
}

/**
 * Un poste de la maquette : plateau sur caisson à tiroirs et deux pieds, écran sombre posé sur la
 * gauche (l'agent reste visible), clavier, souris, tasse de café, feuille et chaise à roulettes.
 */
function deskParts({ top, pedestal, chair, mug }: DeskStyle): LocalPart[] {
  return [
    { part: "desk-top", offset: [0, 0.76, 0], size: [1.8, 0.08, 0.9], color: top },
    { part: "desk-edge", offset: [0, 0.71, 0], size: [1.78, 0.03, 0.88], color: shade(top, 0.8) },
    ...[-0.38, 0.38].map((z): LocalPart => ({
      part: "desk-leg",
      offset: [-0.82, 0.35, z],
      size: [0.08, 0.7, 0.08],
      color: pedestal,
    })),
    { part: "desk-drawer", offset: [0.62, 0.35, 0], size: [0.46, 0.7, 0.8], color: pedestal },
    ...[0.5, 0.26].map((y): LocalPart => ({
      part: "desk-handle",
      offset: [0.62, y, 0.41],
      size: [0.24, 0.035, 0.02],
      color: "#f3f1ec",
    })),
    { part: "monitor-foot", offset: [-0.55, 0.815, -0.18], size: [0.34, 0.03, 0.22], color: DARK },
    { part: "monitor-neck", offset: [-0.55, 0.93, -0.22], size: [0.07, 0.22, 0.05], color: DARK },
    { part: "monitor-frame", offset: [-0.55, 1.2, -0.2], size: [0.66, 0.44, 0.05], color: DARK },
    {
      part: "monitor-screen",
      emissive: true,
      offset: [-0.55, 1.2, -0.17],
      size: [0.6, 0.38, 0.01],
      color: "#8fd3f4",
    },
    {
      part: "monitor-logo",
      shape: "sphere",
      offset: [-0.55, 1.2, -0.228],
      size: [0.09, 0.09, 0.02],
      color: "#424a5e",
    },
    { part: "keyboard", offset: [0, 0.81, 0.2], size: [0.54, 0.025, 0.2], color: "#d9dde6" },
    ...[0.15, 0.2, 0.25].map((z): LocalPart => ({
      part: "keyboard-keys",
      offset: [0, 0.825, z],
      size: [0.48, 0.008, 0.03],
      color: "#9aa3b5",
    })),
    {
      part: "mouse",
      shape: "sphere",
      offset: [0.38, 0.815, 0.22],
      size: [0.08, 0.05, 0.12],
      color: "#dfe3ea",
    },
    {
      part: "mug",
      shape: "cylinder",
      offset: [-0.4, 0.87, 0.24],
      size: [0.11, 0.14, 0.11],
      color: mug,
    },
    {
      part: "mug-coffee",
      shape: "cylinder",
      offset: [-0.4, 0.942, 0.24],
      size: [0.085, 0.006, 0.085],
      color: "#4a2f22",
    },
    { part: "paper", offset: [0.62, 0.805, 0.1], size: [0.3, 0.01, 0.4], color: PAPER },
    ...[0, 0.08, 0.16].map((z): LocalPart => ({
      part: "paper-line",
      offset: [0.62, 0.812, z],
      size: [0.22, 0.004, 0.015],
      color: "#9aa3b5",
    })),
    ...chairParts(chair),
  ];
}

const WALNUT = "#533a2a";
const LEATHER = "#1e2028";
const GOLD = "#c9a227";

/**
 * Bureau design du CEO (#89) : plateau en noyer de 3,2 m sur deux pieds-panneaux, grand écran
 * incurvé, lampe, plaque dorée et fauteuil à haut dossier. Même repère et même chaise (pivot du
 * personnage) qu'un poste standard.
 */
const CEO_PARTS: readonly LocalPart[] = [
  {
    part: "ceo-desk-top",
    offset: [0, 0.76, 0],
    size: [CEO_DESK_FOOTPRINT.width, 0.1, CEO_DESK_FOOTPRINT.depth],
    color: WALNUT,
  },
  { part: "ceo-desk-leg", offset: [-1.5, 0.36, 0], size: [0.1, 0.72, 1.1], color: "#2f3640" },
  { part: "ceo-desk-leg", offset: [1.5, 0.36, 0], size: [0.1, 0.72, 1.1], color: "#2f3640" },
  { part: "ceo-desk-panel", offset: [0, 0.42, -0.5], size: [2.9, 0.6, 0.05], color: "#3d2a1d" },
  { part: "ceo-monitor-neck", offset: [0, 0.95, -0.3], size: [0.08, 0.3, 0.08], color: DARK },
  { part: "ceo-monitor-frame", offset: [0, 1.28, -0.3], size: [1.5, 0.64, 0.05], color: DARK },
  {
    part: "ceo-monitor-screen",
    emissive: true,
    offset: [0, 1.28, -0.272],
    size: [1.42, 0.56, 0.01],
    color: "#9bd6ff",
  },
  { part: "ceo-keyboard", offset: [0, 0.82, 0.2], size: [0.55, 0.02, 0.18], color: "#d1d5db" },
  { part: "ceo-nameplate", offset: [-0.9, 0.84, 0.4], size: [0.45, 0.06, 0.1], color: GOLD },
  {
    part: "ceo-lamp-base",
    shape: "cylinder",
    offset: [1.2, 0.83, -0.2],
    size: [0.2, 0.04, 0.2],
    color: DARK,
  },
  { part: "ceo-lamp-arm", offset: [1.2, 1.05, -0.2], size: [0.04, 0.4, 0.04], color: DARK },
  {
    part: "ceo-lamp-shade",
    emissive: true,
    offset: [1.2, 1.28, -0.2],
    size: [0.3, 0.1, 0.3],
    color: "#ffe9a8",
  },
  {
    part: "ceo-chair-seat",
    offset: [0, 0.5, CHAIR_OFFSET_Z],
    size: [0.66, 0.1, 0.6],
    color: LEATHER,
  },
  { part: "ceo-chair-back", offset: [0, 1.0, 1.28], size: [0.66, 0.9, 0.1], color: LEATHER },
  { part: "ceo-chair-headrest", offset: [0, 1.58, 1.3], size: [0.4, 0.22, 0.1], color: LEATHER },
  {
    part: "ceo-chair-arm",
    offset: [-0.38, 0.68, CHAIR_OFFSET_Z],
    size: [0.06, 0.05, 0.4],
    color: METAL,
  },
  {
    part: "ceo-chair-arm",
    offset: [0.38, 0.68, CHAIR_OFFSET_Z],
    size: [0.06, 0.05, 0.4],
    color: METAL,
  },
  {
    part: "ceo-chair-pole",
    offset: [0, 0.26, CHAIR_OFFSET_Z],
    size: [0.07, 0.4, 0.07],
    color: METAL,
  },
  {
    part: "ceo-chair-base",
    offset: [0, 0.05, CHAIR_OFFSET_Z],
    size: [0.7, 0.04, 0.09],
    color: METAL,
  },
  {
    part: "ceo-chair-base",
    offset: [0, 0.05, CHAIR_OFFSET_Z],
    size: [0.09, 0.04, 0.7],
    color: METAL,
  },
];

/** Poste, éventuellement occupé : l'occupant est dessiné à part (`character-primitives`). */
export type OccupiedWorkstation = Workstation & {
  occupant?: { color: string } | null;
  /** `ceo` : le bureau design du CEO (#89) au lieu d'un poste standard. */
  design?: "ceo";
};

/** Pièces de tous les postes d'une pièce, dans le repère de la scène (rotation du poste appliquée). */
export function buildWorkstationPrimitives(
  workstations: readonly OccupiedWorkstation[],
  ambiance: RoomAmbiance = DEFAULT_ROOM_AMBIANCE,
): Primitive[] {
  const parts = deskParts(AMBIANCE_STYLES[ambiance].desk);
  return workstations.flatMap((workstation) =>
    placeParts(
      workstation.position,
      workstation.rotationY,
      workstation.design === "ceo" ? CEO_PARTS : parts,
    ),
  );
}
