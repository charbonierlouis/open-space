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

/** Poste, éventuellement occupé : l'occupant est dessiné à part (`character-primitives`). */
export type OccupiedWorkstation = Workstation & { occupant?: { color: string } | null };

const CHAIR_COLORS = ["#ef6f6c", "#5b8def", "#4fb286", "#f2b84b", "#9b72cf", "#e98a4b"];

/** Pièces de tous les postes, dans le repère de la scène (rotation du poste appliquée). */
export function buildWorkstationPrimitives(
  workstations: readonly OccupiedWorkstation[],
): Primitive[] {
  return workstations.flatMap((workstation, index) => {
    const chairColor = CHAIR_COLORS[index % CHAIR_COLORS.length]!;
    const parts = PARTS.map((part) =>
      part.color === CHAIR ? { ...part, color: chairColor } : part,
    );
    return placeParts(workstation.position, workstation.rotationY, parts);
  });
}
