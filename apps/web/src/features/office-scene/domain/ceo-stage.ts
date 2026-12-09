import type { FloorPlan } from "./floor-plan";

/**
 * Ce que fait le CEO dans son bureau (#89) : il se tient tranquille, il lit quand il analyse une
 * tâche (« Le CEO réfléchit… »), puis il fait un geste vers le bureau de l'agent choisi quand il la
 * confie, avant de revenir au repos. Machine d'états pure : la scène ne connaît ni les tâches ni le
 * bridge, la composition (`src/app`) traduit les décisions du CEO en événements.
 */
export type CeoStage =
  | { readonly mode: "idle" }
  | { readonly mode: "thinking" }
  /**
   * `thinkingPending` : une autre décision a commencé pendant le geste. Le geste a la priorité et va à
   * son terme ; la réflexion démarre ensuite.
   */
  | {
      readonly mode: "delegating";
      readonly agentId: string;
      readonly thinkingPending: boolean;
    };

export type CeoStageEvent =
  | { readonly type: "thinking-started" }
  /** La réflexion s'arrête sans décision (échec, embauche suggérée, demande annulée). */
  | { readonly type: "thinking-stopped" }
  | { readonly type: "decided"; readonly agentId: string }
  | { readonly type: "gesture-ended" };

export const IDLE_CEO_STAGE: CeoStage = { mode: "idle" };

/** Durée du geste vers le bureau de l'agent choisi, avant le retour au repos. */
export const CEO_GESTURE_DURATION_MS = 3000;

export function reduceCeoStage(stage: CeoStage, event: CeoStageEvent): CeoStage {
  switch (event.type) {
    case "thinking-started":
      return stage.mode === "delegating"
        ? stage.thinkingPending
          ? stage
          : { ...stage, thinkingPending: true }
        : { mode: "thinking" };
    case "decided":
      return {
        mode: "delegating",
        agentId: event.agentId,
        // Une réflexion déjà signalée pendant le geste précédent reste due.
        thinkingPending: stage.mode === "delegating" && stage.thinkingPending,
      };
    case "thinking-stopped":
      if (stage.mode === "thinking") return IDLE_CEO_STAGE;
      return stage.mode === "delegating" && stage.thinkingPending
        ? { ...stage, thinkingPending: false }
        : stage;
    case "gesture-ended":
      if (stage.mode !== "delegating") return stage;
      return stage.thinkingPending ? { mode: "thinking" } : IDLE_CEO_STAGE;
  }
}

/** Texte de la bulle au-dessus du CEO ; `null` au repos. */
export function ceoBubbleText(stage: CeoStage): string | null {
  switch (stage.mode) {
    case "thinking":
      return "Le CEO réfléchit…";
    case "delegating":
      return "Tâche confiée !";
    case "idle":
      return null;
  }
}

/**
 * Cap (`rotationY`) pour faire face à `to` depuis `from` : l'avant d'un personnage est -Z local, que
 * `rotationY` envoie vers (-sin, -cos) dans la scène.
 */
export function headingToward(
  from: { x: number; z: number },
  to: { x: number; z: number },
): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

/** Le bureau (le poste) de l'agent choisi, dans n'importe quelle pièce ; `null` s'il est introuvable. */
export function findGestureTarget(
  plan: FloorPlan,
  agentId: string,
): { x: number; z: number } | null {
  for (const room of plan.rooms) {
    const station = room.workstations.find((w) => w.occupant?.id === agentId);
    if (station) return station.position;
  }
  return null;
}

/**
 * Pose du CEO : angles (radians) que la scène applique aux pièces mobiles de son avatar. `yaw` : tour du
 * buste vers le bureau désigné, relatif à son cap au bureau ; `paper` : le document qu'il lit.
 */
export interface CeoPose {
  yaw: number;
  headPitch: number;
  armLeftPitch: number;
  armRightPitch: number;
  paper: boolean;
}

export const createCeoPose = (): CeoPose => ({
  yaw: 0,
  headPitch: 0,
  armLeftPitch: 0,
  armRightPitch: 0,
  paper: false,
});

/** Durée (s) du pivot vers le bureau désigné au début du geste. */
const TURN_SECONDS = 0.4;

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/**
 * Pose à `seconds` après le début de l'état courant. Réécrit `out` (appelée à chaque image : aucune
 * allocation). Repos : bras sur le bureau. Réflexion : tête baissée sur un document tenu à deux mains.
 * Geste : le buste pivote vers `gestureYaw` puis le bras droit se tend vers le bureau choisi.
 */
export function computeCeoPose(
  out: CeoPose,
  stage: CeoStage,
  seconds: number,
  gestureYaw: number,
): CeoPose {
  out.yaw = 0;
  out.headPitch = 0;
  out.armLeftPitch = 0;
  out.armRightPitch = 0;
  out.paper = false;
  if (stage.mode === "thinking") {
    // Pose de lecture figée : une réflexion peut durer longtemps, elle ne doit pas coûter une image
    // par seconde de plus ; la bulle « Le CEO réfléchit… » dit que le CEO travaille.
    out.headPitch = 0.45;
    out.armLeftPitch = 0.7;
    out.armRightPitch = 0.7;
    out.paper = true;
  } else if (stage.mode === "delegating") {
    const turn = smooth(seconds / TURN_SECONDS);
    out.yaw = gestureYaw * turn;
    out.armRightPitch = turn * (0.35 + 0.04 * Math.sin(seconds * 6));
  }
  return out;
}

/** Seul le geste (pivot, bras qui bouge) demande des images en continu ; repos et lecture sont figés. */
export function ceoStageNeedsFrames(stage: CeoStage): boolean {
  return stage.mode === "delegating";
}

/** Instant de la pose figée (préférence « moins de mouvement ») : l'arrivée du geste, la lecture. */
export function ceoFrozenSeconds(stage: CeoStage): number {
  return stage.mode === "delegating" ? TURN_SECONDS * 2 : 0;
}

/** Angle ramené dans ]-π, π] : le chemin le plus court pour pivoter. */
function wrapAngle(angle: number): number {
  const turn = Math.PI * 2;
  return angle - turn * Math.round(angle / turn);
}

/**
 * Tour du buste (relatif au cap du CEO à son bureau) pour faire face au bureau désigné ; 0 si l'agent
 * choisi n'est pas dans la scène (`target` nul).
 */
export function gestureYawFor(
  character: { pivot: { x: number; z: number }; rotationY: number },
  target: { x: number; z: number } | null,
): number {
  if (target === null) return 0;
  return wrapAngle(headingToward(character.pivot, target) - character.rotationY);
}
