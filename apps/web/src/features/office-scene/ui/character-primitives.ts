import { STANDING_HIP_Y } from "../domain/break-trip";
import type { PlacedCharacter } from "../domain/characters";
import type { LocalPart } from "./primitives";

const PANTS = "#2f3b52";
const SKIN = "#f2c9a0";
const ACCESSORY_DARK = "#1f2933";

/** Pivot du cou et des épaules (repère du pivot) : la scène y accroche la tête et les bras mobiles. */
export const AGENT_NECK: [number, number, number] = [0, 0.6, 0];
export const AGENT_SHOULDERS = {
  left: [-0.27, 0.34, 0.02] as [number, number, number],
  right: [0.27, 0.34, 0.02] as [number, number, number],
};

/** Hanches : les jambes tendues d'un agent debout s'y balancent (#345). */
export const AGENT_HIPS = {
  left: [-0.1, 0.04, 0] as [number, number, number],
  right: [0.1, 0.04, 0] as [number, number, number],
};

/** Ce qui distingue un agent des autres : tenue, cheveux, teint, accessoire (#8). */
export type AgentLook = Pick<PlacedCharacter, "color" | "hairColor" | "skinColor" | "accessory">;

/** Pièces de l'accessoire, dans le repère de la tête (donc déplacées avec elle). */
function accessoryParts(look: AgentLook): LocalPart[] {
  switch (look.accessory) {
    case "none":
      return [];
    case "glasses":
      return [
        {
          part: "glasses-lens",
          offset: [-0.075, 0.76, -0.155],
          size: [0.1, 0.07, 0.02],
          color: ACCESSORY_DARK,
        },
        {
          part: "glasses-lens",
          offset: [0.075, 0.76, -0.155],
          size: [0.1, 0.07, 0.02],
          color: ACCESSORY_DARK,
        },
        {
          part: "glasses-bridge",
          offset: [0, 0.765, -0.155],
          size: [0.05, 0.015, 0.02],
          color: ACCESSORY_DARK,
        },
      ];
    case "cap":
      return [
        {
          part: "cap-crown",
          shape: "hemisphere",
          offset: [0, 0.855, 0.005],
          size: [0.36, 0.2, 0.36],
          color: look.color,
        },
        { part: "cap-visor", offset: [0, 0.84, -0.2], size: [0.22, 0.02, 0.14], color: look.color },
      ];
    case "headset":
      return [
        {
          part: "headset-pad",
          offset: [-0.165, 0.74, 0],
          size: [0.05, 0.11, 0.11],
          color: ACCESSORY_DARK,
        },
        {
          part: "headset-pad",
          offset: [0.165, 0.74, 0],
          size: [0.05, 0.11, 0.11],
          color: ACCESSORY_DARK,
        },
        {
          part: "headset-band",
          offset: [0, 0.935, 0],
          size: [0.34, 0.025, 0.05],
          color: ACCESSORY_DARK,
        },
      ];
  }
}

/** Articulation à laquelle une pièce est attachée : fixe (buste, jambes pliées), tête, bras ou jambe. */
export type AvatarJoint = "fixed" | "head" | "armLeft" | "armRight" | "legLeft" | "legRight";
/** Accessoire de pose : affiché seulement dans la pose qui le demande. */
export type AvatarProp = "folder" | "terminal" | "thoughts" | "cup";
/** Pièce visible seulement assis (jambes pliées) ou debout (jambes tendues). */
export type AvatarStance = "seated" | "standing";

/**
 * Pièce d'un avatar instancié : sa forme unité, son articulation, l'accessoire de pose dont elle fait
 * partie et son inclinaison propre (radians autour de X puis de Y, repère du pivot).
 */
export interface AvatarPart extends LocalPart {
  joint: AvatarJoint;
  prop?: AvatarProp;
  stance?: AvatarStance;
  rotation?: { x: number; y: number };
}

const rotatedOffset = (
  group: [number, number, number],
  rotation: { x: number; y: number },
  child: [number, number, number],
): [number, number, number] => {
  const [x, y, z] = child;
  // Rx · Ry appliqué à `child` (même ordre qu'un Euler XYZ de Three), puis décalage du groupe.
  const cy = Math.cos(rotation.y);
  const sy = Math.sin(rotation.y);
  const rx = x * cy + z * sy;
  const rz = -x * sy + z * cy;
  const cx = Math.cos(rotation.x);
  const sx = Math.sin(rotation.x);
  return [group[0] + rx, group[1] + y * cx - rz * sx, group[2] + y * sx + rz * cx];
};

const TERMINAL_AT: [number, number, number] = [0.68, 0.38, -0.95];
const TERMINAL_TILT = { x: -0.25, y: -0.2 };
const TERMINAL_LINES: readonly { y: number; width: number }[] = [
  { y: 0.06, width: 0.18 },
  { y: 0, width: 0.14 },
  { y: -0.06, width: 0.1 },
];

/** Jambes tendues, du bassin au sol, chaussures comprises. */
function standingLegs(): AvatarPart[] {
  return (["left", "right"] as const).flatMap((side): AvatarPart[] => {
    const [x, y, z] = AGENT_HIPS[side];
    const joint = side === "left" ? "legLeft" : "legRight";
    const bottom = -STANDING_HIP_Y;
    return [
      {
        part: "leg-straight",
        offset: [x, (y + bottom) / 2, z],
        size: [0.16, y - bottom, 0.17],
        color: PANTS,
        joint,
        stance: "standing",
      },
      {
        part: "leg-shoe",
        offset: [x, bottom + 0.05, z - 0.04],
        size: [0.17, 0.1, 0.26],
        color: ACCESSORY_DARK,
        joint,
        stance: "standing",
      },
    ];
  });
}

/** Dossier, terminal et bulles de pensée : posés une fois, montrés ou masqués selon la pose. */
function propParts(): AvatarPart[] {
  const thoughts: [number, number, number, number][] = [
    [0.17, 1.0, -0.02, 0.07],
    [0.25, 1.1, -0.02, 0.1],
    [0.35, 1.22, -0.02, 0.14],
  ];
  return [
    {
      part: "arm-right-cup",
      offset: [0.27, 0.43, -0.62],
      size: [0.11, 0.13, 0.11],
      color: "#fafafa",
      joint: "armRight",
      prop: "cup",
    },
    {
      part: "folder",
      offset: [0, 0.6, -0.5],
      size: [0.34, 0.03, 0.26],
      color: "#f2b43a",
      joint: "fixed",
      prop: "folder",
      rotation: { x: -0.5, y: 0 },
    },
    {
      part: "terminal-frame",
      emissive: true,
      offset: TERMINAL_AT,
      size: [0.32, 0.22, 0.02],
      color: "#0b1220",
      joint: "fixed",
      prop: "terminal",
      rotation: TERMINAL_TILT,
    },
    ...TERMINAL_LINES.map(({ y, width }, index): AvatarPart => ({
      part: "terminal-code",
      emissive: true,
      offset: rotatedOffset(TERMINAL_AT, TERMINAL_TILT, [-0.04 + index * 0.02, y, 0.012]),
      size: [width, 0.02, 0.005],
      color: "#4ade80",
      joint: "fixed",
      prop: "terminal",
      rotation: TERMINAL_TILT,
    })),
    ...thoughts.map(([x, y, z, diameter]): AvatarPart => ({
      part: "thought",
      shape: "sphere",
      emissive: true,
      offset: [x, y, z],
      size: [diameter, diameter, diameter],
      color: "#ffffff",
      joint: "fixed",
      prop: "thoughts",
    })),
  ];
}

/** Les pièces qui suivent la tête : crâne, cheveux et accessoire. */
export const isHeadPart = (part: string): boolean =>
  part === "head" ||
  part === "hair" ||
  part.startsWith("glasses") ||
  part.startsWith("cap") ||
  part.startsWith("headset");

/** Côté du bras mobile (manche ou main) auquel appartient la pièce ; `null` pour le reste. */
export function armSideOf(part: string): "left" | "right" | null {
  if (part.startsWith("arm-left")) return "left";
  if (part.startsWith("arm-right")) return "right";
  return null;
}

/**
 * Toutes les pièces d'un avatar instancié : le personnage (`agentAvatarParts`, chaque pièce rattachée à
 * son articulation) puis les accessoires de pose. Le nombre de pièces ne dépend que de l'apparence :
 * `layoutAvatars` les regroupe par forme et matériau, donc le nombre d'appels de dessin ne dépend pas du
 * nombre d'agents.
 */
export function avatarPartsOf(look: AgentLook): AvatarPart[] {
  const body = agentAvatarParts(look).map((part): AvatarPart => {
    const side = armSideOf(part.part);
    const joint: AvatarJoint = isHeadPart(part.part)
      ? "head"
      : side === "left"
        ? "armLeft"
        : side === "right"
          ? "armRight"
          : "fixed";
    return { ...part, joint, ...(part.part === "leg" ? { stance: "seated" as const } : {}) };
  });
  return [...body, ...standingLegs(), ...propParts()];
}

/**
 * Modèle d'un personnage assis, dans le repère de son **pivot** (les hanches, sur l'assise) : avant =
 * -Z (vers l'écran), y vers le haut. Les pièces mobiles sont nommées : `head`, `hair` et l'accessoire
 * (tête), `arm-left*` et `arm-right*` (manche et main) ; le reste (buste, jambes) est fixe. Dessiné et
 * animé par la scène (`AgentAvatarLayer`), hors des instances partagées.
 */
export function agentAvatarParts(look: AgentLook): LocalPart[] {
  const { color, hairColor, skinColor } = look;
  return [
    { part: "torso", offset: [0, 0.3, 0], size: [0.42, 0.55, 0.26], color },
    {
      part: "head",
      shape: "sphere",
      offset: [0, 0.74, -0.01],
      size: [0.3, 0.3, 0.3],
      color: skinColor,
    },
    {
      part: "hair",
      shape: "hemisphere",
      offset: [0, 0.845, 0.02],
      size: [0.33, 0.17, 0.33],
      color: hairColor,
    },
    ...accessoryParts(look),
    { part: "arm-left", offset: [-0.27, 0.34, -0.29], size: [0.1, 0.1, 0.62], color },
    {
      part: "arm-left-hand",
      offset: [-0.27, 0.34, -0.62],
      size: [0.09, 0.09, 0.09],
      color: skinColor,
    },
    { part: "arm-right", offset: [0.27, 0.34, -0.29], size: [0.1, 0.1, 0.62], color },
    {
      part: "arm-right-hand",
      offset: [0.27, 0.34, -0.62],
      size: [0.09, 0.09, 0.09],
      color: skinColor,
    },
    { part: "leg", offset: [-0.1, 0.07, -0.2], size: [0.16, 0.14, 0.44], color: PANTS },
    { part: "leg", offset: [0.1, 0.07, -0.2], size: [0.16, 0.14, 0.44], color: PANTS },
    { part: "leg", offset: [-0.1, -0.22, -0.4], size: [0.14, 0.5, 0.14], color: PANTS },
    { part: "leg", offset: [0.1, -0.22, -0.4], size: [0.14, 0.5, 0.14], color: PANTS },
  ];
}

const SUIT = "#1f2a44";
const SHIRT = "#f8fafc";
const TIE = "#c9a227";
const SHOES = "#16181d";

/** Pivot du cou et des épaules du CEO (repère du pivot) : la scène y accroche la tête et les bras mobiles. */
export const CEO_NECK = AGENT_NECK;
export const CEO_SHOULDERS = AGENT_SHOULDERS;

/**
 * Tenue distinctive du CEO (#89), même repère que `agentAvatarParts` : costume bleu nuit, chemise
 * blanche et cravate dorée. Les pièces mobiles sont nommées : `head` et `hair` (tête), `arm-left*` et
 * `arm-right*` (bras, manche et main) ; le reste est le buste, fixe. Dessiné et animé par la scène, hors des
 * instances partagées.
 */
export function ceoCharacterParts(hairColor: string): LocalPart[] {
  return [
    { part: "torso", offset: [0, 0.3, 0], size: [0.46, 0.58, 0.28], color: SUIT },
    { part: "shirt", offset: [0, 0.38, -0.141], size: [0.14, 0.4, 0.01], color: SHIRT },
    { part: "tie", offset: [0, 0.34, -0.148], size: [0.05, 0.34, 0.01], color: TIE },
    { part: "head", shape: "sphere", offset: [0, 0.74, -0.01], size: [0.3, 0.3, 0.3], color: SKIN },
    {
      part: "hair",
      shape: "hemisphere",
      offset: [0, 0.845, 0.02],
      size: [0.33, 0.17, 0.33],
      color: hairColor,
    },
    { part: "arm-left", offset: [-0.27, 0.34, -0.29], size: [0.11, 0.11, 0.62], color: SUIT },
    { part: "arm-left-hand", offset: [-0.27, 0.34, -0.62], size: [0.09, 0.09, 0.09], color: SKIN },
    { part: "arm-right", offset: [0.27, 0.34, -0.29], size: [0.11, 0.11, 0.62], color: SUIT },
    { part: "arm-right-hand", offset: [0.27, 0.34, -0.62], size: [0.09, 0.09, 0.09], color: SKIN },
    { part: "leg", offset: [-0.1, 0.07, -0.2], size: [0.17, 0.14, 0.44], color: SUIT },
    { part: "leg", offset: [0.1, 0.07, -0.2], size: [0.17, 0.14, 0.44], color: SUIT },
    { part: "leg", offset: [-0.1, -0.22, -0.4], size: [0.15, 0.5, 0.15], color: SUIT },
    { part: "leg", offset: [0.1, -0.22, -0.4], size: [0.15, 0.5, 0.15], color: SUIT },
    { part: "shoe", offset: [-0.1, -0.5, -0.44], size: [0.16, 0.08, 0.28], color: SHOES },
    { part: "shoe", offset: [0.1, -0.5, -0.44], size: [0.16, 0.08, 0.28], color: SHOES },
  ];
}
