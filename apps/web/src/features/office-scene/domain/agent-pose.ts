import type { AgentActivity } from "@open-space/shared/domain";

/**
 * Pose d'un agent assis (#8) : ce qu'il fait de ses mains et de sa tête, en fonction de son activité.
 * Les poses sont procédurales (aucun modèle glTF) : la scène n'applique que des angles aux pièces
 * mobiles de l'avatar, comme pour le CEO (#89).
 */
export type PoseKind =
  | "rest"
  | "typing"
  | "terminal"
  | "reading"
  | "thinking"
  | "hand-raised"
  | "done"
  | "error"
  | "paused";

/**
 * Une activité (ou son absence : agent sans tâche) → la pose de l'avatar ; huit activités, huit poses.
 * `paused` (limite d'usage atteinte) prime, sauf sur une erreur ou une demande d'accord, comme la
 * pastille.
 */
export function poseKindFor(activity: AgentActivity | undefined, paused = false): PoseKind {
  if (paused && activity !== "error" && activity !== "waiting_permission") return "paused";
  switch (activity) {
    case "editing":
      return "typing";
    case "reading":
      return "reading";
    case "running_command":
      return "terminal";
    case "thinking":
      return "thinking";
    case "waiting_permission":
      return "hand-raised";
    case "done":
      return "done";
    case "error":
      return "error";
    case "idle":
    case undefined:
      return "rest";
  }
}

/**
 * Angles (radians) appliqués aux pièces mobiles et accessoires affichés. `*Pitch` d'un bras : positif =
 * le bras monte (0 = posé à l'horizontale sur le bureau) ; `headPitch` positif = la tête s'incline vers
 * le bas ; `headYaw` : tour de la tête.
 */
export interface AgentPose {
  headPitch: number;
  headYaw: number;
  armLeftPitch: number;
  armRightPitch: number;
  /** Le dossier consulté, tenu à deux mains. */
  folder: boolean;
  /** La fenêtre de terminal posée sur le bureau. */
  terminal: boolean;
  /** Les bulles de pensée au-dessus de la tête. */
  thoughts: boolean;
}

export const createAgentPose = (): AgentPose => ({
  headPitch: 0,
  headYaw: 0,
  armLeftPitch: 0,
  armRightPitch: 0,
  folder: false,
  terminal: false,
  thoughts: false,
});

const TURN = Math.PI * 2;

/**
 * Pose `seconds` après le début de l'état. Réécrit `out` (appelée à chaque image : aucune allocation).
 * Frappe, terminal et main levée oscillent ; les autres poses sont figées (aucune image à redemander).
 */
export function computeAgentPose(out: AgentPose, kind: PoseKind, seconds: number): AgentPose {
  out.headPitch = 0;
  out.headYaw = 0;
  out.armLeftPitch = 0;
  out.armRightPitch = 0;
  out.folder = false;
  out.terminal = false;
  out.thoughts = false;
  switch (kind) {
    case "rest":
      break;
    case "typing": {
      // Les mains frappent à tour de rôle sur le clavier, la tête penchée vers l'écran.
      const swing = 0.08 * Math.sin(seconds * TURN * 3);
      out.armLeftPitch = 0.05 + swing;
      out.armRightPitch = 0.05 - swing;
      out.headPitch = 0.18;
      break;
    }
    case "terminal": {
      // Même geste, plus vif et plus ample : une commande tourne dans la fenêtre de terminal.
      const swing = 0.1 * Math.sin(seconds * TURN * 5);
      out.armLeftPitch = 0.07 + swing;
      out.armRightPitch = 0.07 - swing;
      out.headPitch = 0.26;
      out.terminal = true;
      break;
    }
    case "reading":
      out.headPitch = 0.45;
      out.armLeftPitch = 0.7;
      out.armRightPitch = 0.7;
      out.folder = true;
      break;
    case "thinking":
      out.headPitch = -0.12;
      out.headYaw = 0.3;
      out.armRightPitch = 1.05;
      out.thoughts = true;
      break;
    case "hand-raised":
      out.armRightPitch = 2.7 + 0.25 * Math.sin(seconds * TURN * 1.5);
      break;
    case "done":
      out.headPitch = -0.15;
      out.armLeftPitch = 2.7;
      out.armRightPitch = 2.7;
      break;
    case "paused":
      // Mains derrière la tête, renversé sur sa chaise.
      out.headPitch = -0.2;
      out.armLeftPitch = 2.45;
      out.armRightPitch = 2.45;
      break;
    case "error":
      out.headPitch = 0.6;
      out.armLeftPitch = 0.4;
      out.armRightPitch = 1.5;
      break;
  }
  return out;
}

/** Durée (s) de la fusion d'une pose vers la suivante quand l'activité change. */
export const BLEND_SECONDS = 0.3;

const ANIMATED: ReadonlySet<PoseKind> = new Set(["typing", "terminal", "hand-raised"]);

/**
 * L'avatar a encore besoin d'images : une pose animée, ou la fusion qui suit un changement. Repos,
 * lecture, réflexion, fin et erreur sont figés : une fois posés, plus rien à redessiner.
 */
export function poseNeedsFrames(kind: PoseKind, secondsInPose: number): boolean {
  return ANIMATED.has(kind) || secondsInPose < BLEND_SECONDS;
}

/** Instant de la pose animée figée (« moins de mouvement ») : le geste à son point le plus lisible. */
const FROZEN_SECONDS: Partial<Record<PoseKind, number>> = {
  typing: 1 / 12,
  terminal: 1 / 20,
  "hand-raised": 1 / 6,
};

export function poseFrozenSeconds(kind: PoseKind): number {
  return FROZEN_SECONDS[kind] ?? 0;
}

/**
 * État d'un avatar : la pose visée, depuis quand, et la pose affichée à la dernière image (point de
 * départ de la fusion, pour qu'un changement en pleine fusion ne saute pas).
 */
export interface PoseMachine {
  kind: PoseKind;
  /** Horloge (s) du début de la pose courante. */
  since: number;
  blending: boolean;
  from: AgentPose;
  shown: AgentPose;
  target: AgentPose;
}

/** Machine déjà posée dans `kind` (au chargement : pas de glissement depuis le repos). */
export function createPoseMachine(kind: PoseKind, now: number): PoseMachine {
  return {
    kind,
    since: now,
    blending: false,
    from: createAgentPose(),
    shown: createAgentPose(),
    target: createAgentPose(),
  };
}

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

function copyPose(into: AgentPose, source: AgentPose): void {
  into.headPitch = source.headPitch;
  into.headYaw = source.headYaw;
  into.armLeftPitch = source.armLeftPitch;
  into.armRightPitch = source.armRightPitch;
  into.folder = source.folder;
  into.terminal = source.terminal;
  into.thoughts = source.thoughts;
}

/**
 * Pose à afficher à l'instant `now` (s) pour l'activité courante `kind`. Quand `kind` change, les
 * angles glissent de la pose affichée vers la nouvelle en `BLEND_SECONDS` (les accessoires basculent à
 * mi-course) : l'animation suit l'activité en temps réel, sans saut. « Moins de mouvement » : la
 * nouvelle pose est posée aussitôt, figée. Réécrit `out` (aucune allocation).
 */
export function advancePose(
  machine: PoseMachine,
  kind: PoseKind,
  now: number,
  out: AgentPose,
  options: { reducedMotion?: boolean } = {},
): AgentPose {
  if (options.reducedMotion) {
    machine.kind = kind;
    machine.since = now;
    machine.blending = false;
    computeAgentPose(out, kind, poseFrozenSeconds(kind));
    copyPose(machine.shown, out);
    return out;
  }
  if (kind !== machine.kind) {
    copyPose(machine.from, machine.shown);
    machine.kind = kind;
    machine.since = now;
    machine.blending = true;
  }
  const seconds = now - machine.since;
  const target = computeAgentPose(machine.target, kind, seconds);
  const t = machine.blending ? seconds / BLEND_SECONDS : 1;
  if (t >= 1) {
    machine.blending = false;
    copyPose(out, target);
  } else {
    const weight = smooth(t);
    const { from } = machine;
    out.headPitch = mix(from.headPitch, target.headPitch, weight);
    out.headYaw = mix(from.headYaw, target.headYaw, weight);
    out.armLeftPitch = mix(from.armLeftPitch, target.armLeftPitch, weight);
    out.armRightPitch = mix(from.armRightPitch, target.armRightPitch, weight);
    const source = t < 0.5 ? from : target;
    out.folder = source.folder;
    out.terminal = source.terminal;
    out.thoughts = source.thoughts;
  }
  copyPose(machine.shown, out);
  return out;
}
