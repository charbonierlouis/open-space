import type { Workstation } from "../domain/office-layout";

/** Pièce de mobilier : un pavé coloré, rendu par instanciation (un seul draw call pour la scène). */
export type WorkstationPart =
  | "desk-top"
  | "desk-leg"
  | "monitor-foot"
  | "monitor-neck"
  | "monitor-frame"
  | "monitor-screen"
  | "keyboard"
  | "chair-seat"
  | "chair-back"
  | "chair-pole"
  | "chair-base"
  | "agent-body"
  | "agent-head";

export interface BoxSpec {
  part: WorkstationPart;
  /** Centre du pavé dans le repère de la scène. */
  position: [number, number, number];
  rotationY: number;
  /** Dimensions `[x, y, z]` avant rotation. */
  size: [number, number, number];
  color: string;
}

interface PartTemplate {
  part: WorkstationPart;
  /** Décalage du centre dans le repère du poste (y vers le haut, la chaise du côté +Z). */
  offset: [number, number, number];
  size: [number, number, number];
  /** Couleur fixe, ou `"chair"` : couleur propre au poste. */
  color: string;
}

const CHAIR = "chair";
const WOOD = "#c9a272";
const METAL = "#6b7280";
const DARK = "#1f2933";

/** Un poste de travail : bureau, écran, clavier et chaise, en pavés low-poly (1 unité ≈ 1 m). */
const PARTS: readonly PartTemplate[] = [
  { part: "desk-top", offset: [0, 0.76, 0], size: [1.8, 0.08, 0.9], color: WOOD },
  { part: "desk-leg", offset: [-0.82, 0.36, -0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-leg", offset: [0.82, 0.36, -0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-leg", offset: [-0.82, 0.36, 0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "desk-leg", offset: [0.82, 0.36, 0.38], size: [0.08, 0.72, 0.08], color: METAL },
  { part: "monitor-foot", offset: [0, 0.815, -0.2], size: [0.32, 0.03, 0.2], color: DARK },
  { part: "monitor-neck", offset: [0, 0.93, -0.2], size: [0.06, 0.2, 0.06], color: DARK },
  { part: "monitor-frame", offset: [0, 1.22, -0.2], size: [0.84, 0.5, 0.04], color: DARK },
  { part: "monitor-screen", offset: [0, 1.22, -0.175], size: [0.76, 0.42, 0.01], color: "#8fd3f4" },
  { part: "keyboard", offset: [0, 0.81, 0.22], size: [0.5, 0.02, 0.18], color: "#d1d5db" },
  { part: "chair-seat", offset: [0, 0.5, 0.95], size: [0.52, 0.08, 0.52], color: CHAIR },
  { part: "chair-back", offset: [0, 0.86, 1.2], size: [0.52, 0.6, 0.07], color: CHAIR },
  { part: "chair-pole", offset: [0, 0.26, 0.95], size: [0.06, 0.4, 0.06], color: METAL },
  { part: "chair-base", offset: [0, 0.03, 0.95], size: [0.6, 0.05, 0.08], color: METAL },
  { part: "chair-base", offset: [0, 0.03, 0.95], size: [0.08, 0.05, 0.6], color: METAL },
];

/** Marqueur d'agent assis sur la chaise : un corps et une tête, à la couleur de l'agent. */
const AGENT_MARKER: readonly Omit<PartTemplate, "color">[] = [
  { part: "agent-body", offset: [0, 0.82, 0.95], size: [0.4, 0.5, 0.28] },
  { part: "agent-head", offset: [0, 1.22, 0.95], size: [0.28, 0.28, 0.28] },
];

/** Poste, éventuellement occupé : l'occupant ajoute le marqueur de sa couleur. */
export type OccupiedWorkstation = Workstation & { occupant?: { color: string } | null };

const CHAIR_COLORS = ["#ef6f6c", "#5b8def", "#4fb286", "#f2b84b", "#9b72cf", "#e98a4b"];

/** Pièces de tous les postes, dans le repère de la scène (rotation du poste appliquée). */
export function buildWorkstationBoxes(workstations: readonly OccupiedWorkstation[]): BoxSpec[] {
  return workstations.flatMap((workstation, index) => {
    const cos = Math.cos(workstation.rotationY);
    const sin = Math.sin(workstation.rotationY);
    const chairColor = CHAIR_COLORS[index % CHAIR_COLORS.length]!;
    const templates: readonly PartTemplate[] = workstation.occupant
      ? [...PARTS, ...AGENT_MARKER.map((t) => ({ ...t, color: workstation.occupant!.color }))]
      : PARTS;
    return templates.map(({ part, offset: [ox, oy, oz], size, color }): BoxSpec => ({
      part,
      // Rotation autour de Y (sens de Three : x' = x·cos + z·sin, z' = −x·sin + z·cos).
      position: [
        workstation.position.x + ox * cos + oz * sin,
        oy,
        workstation.position.z - ox * sin + oz * cos,
      ],
      rotationY: workstation.rotationY,
      size,
      color: color === CHAIR ? chairColor : color,
    }));
  });
}
