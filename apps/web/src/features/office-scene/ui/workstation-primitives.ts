import { CEO_DESK_FOOTPRINT } from "../domain/ceo-office";
import { CHAIR_OFFSET_Z } from "../domain/characters";
import type { Workstation } from "../domain/office-layout";
import { placeParts, type LocalPart, type Primitive } from "./primitives";

const CHAIR = "chair";
const WOOD = "#c9a272";
const DARK_WOOD = "#b48a5a";
const METAL = "#6b7280";
const DARK = "#1f2933";

/** Un poste de travail détaillé : bureau et caisson, écran, clavier, souris, mug, chaise à roulettes. */
const PARTS: readonly LocalPart[] = [
  { part: "desk-top", offset: [0, 0.76, 0], size: [1.8, 0.08, 0.9], color: WOOD },
  { part: "desk-leg", offset: [-0.82, 0.36, -0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-leg", offset: [0.82, 0.36, -0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-leg", offset: [-0.82, 0.36, 0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-leg", offset: [0.82, 0.36, 0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-drawer", offset: [0.56, 0.4, 0], size: [0.46, 0.64, 0.7], color: DARK_WOOD },
  { part: "monitor-foot", offset: [0, 0.815, -0.2], size: [0.32, 0.03, 0.2], color: DARK },
  { part: "monitor-neck", offset: [0, 0.93, -0.2], size: [0.06, 0.2, 0.06], color: DARK },
  { part: "monitor-frame", offset: [0, 1.22, -0.2], size: [0.84, 0.5, 0.04], color: DARK },
  {
    part: "monitor-screen",
    emissive: true,
    offset: [0, 1.22, -0.175],
    size: [0.76, 0.42, 0.01],
    color: "#8fd3f4",
  },
  { part: "keyboard", offset: [0, 0.81, 0.22], size: [0.5, 0.02, 0.18], color: "#d1d5db" },
  { part: "mouse", offset: [0.42, 0.815, 0.22], size: [0.07, 0.03, 0.11], color: "#9ca3af" },
  {
    part: "mug",
    shape: "cylinder",
    offset: [-0.62, 0.86, 0.08],
    size: [0.09, 0.11, 0.09],
    color: "#f4f4f5",
  },
  { part: "chair-seat", offset: [0, 0.5, CHAIR_OFFSET_Z], size: [0.52, 0.08, 0.52], color: CHAIR },
  { part: "chair-back", offset: [0, 0.86, 1.2], size: [0.52, 0.6, 0.07], color: CHAIR },
  {
    part: "chair-arm",
    offset: [-0.3, 0.68, CHAIR_OFFSET_Z + 0.02],
    size: [0.05, 0.04, 0.34],
    color: METAL,
  },
  {
    part: "chair-arm",
    offset: [0.3, 0.68, CHAIR_OFFSET_Z + 0.02],
    size: [0.05, 0.04, 0.34],
    color: METAL,
  },
  { part: "chair-pole", offset: [0, 0.26, CHAIR_OFFSET_Z], size: [0.06, 0.4, 0.06], color: METAL },
  { part: "chair-base", offset: [0, 0.05, CHAIR_OFFSET_Z], size: [0.6, 0.04, 0.08], color: METAL },
  { part: "chair-base", offset: [0, 0.05, CHAIR_OFFSET_Z], size: [0.08, 0.04, 0.6], color: METAL },
  ...[
    [-0.3, 0],
    [0.3, 0],
    [0, -0.3],
    [0, 0.3],
  ].map(([x, z]): LocalPart => ({
    part: "chair-wheel",
    shape: "cylinder",
    offset: [x!, 0.035, CHAIR_OFFSET_Z + z!],
    size: [0.08, 0.07, 0.08],
    color: DARK,
  })),
];

const WALNUT = "#5b3e2b";
const LEATHER = "#262b36";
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

const CHAIR_COLORS = ["#ef6f6c", "#5b8def", "#4fb286", "#f2b84b", "#9b72cf", "#e98a4b"];

/** Pièces de tous les postes, dans le repère de la scène (rotation du poste appliquée). */
export function buildWorkstationPrimitives(
  workstations: readonly OccupiedWorkstation[],
): Primitive[] {
  return workstations.flatMap((workstation, index) => {
    if (workstation.design === "ceo") {
      return placeParts(workstation.position, workstation.rotationY, CEO_PARTS);
    }
    const chairColor = CHAIR_COLORS[index % CHAIR_COLORS.length]!;
    const parts = PARTS.map((part) =>
      part.color === CHAIR ? { ...part, color: chairColor } : part,
    );
    return placeParts(workstation.position, workstation.rotationY, parts);
  });
}
