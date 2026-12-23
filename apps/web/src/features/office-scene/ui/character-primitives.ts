import { STANDING_HIP_Y } from "../domain/break-trip";
import type { PlacedCharacter } from "../domain/characters";
import { shade, type LocalPart } from "./primitives";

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
export type AgentLook = Pick<
  PlacedCharacter,
  "color" | "hairColor" | "skinColor" | "accessory" | "hairStyle"
>;

/** Pièces de l'accessoire, dans le repère de la tête (donc déplacées avec elle). */
function accessoryParts(look: AgentLook): LocalPart[] {
  switch (look.accessory) {
    case "none":
      return [];
    case "glasses":
      return [
        ...[-0.065, 0.065].flatMap((x): LocalPart[] => [
          {
            part: "glasses-lens",
            offset: [x, 0.788, -0.178],
            size: [0.095, 0.014, 0.012],
            color: ACCESSORY_DARK,
          },
          {
            part: "glasses-rim",
            offset: [x, 0.724, -0.178],
            size: [0.095, 0.014, 0.012],
            color: ACCESSORY_DARK,
          },
        ]),
        {
          part: "glasses-bridge",
          offset: [0, 0.765, -0.178],
          size: [0.04, 0.012, 0.012],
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
      offset: [0.22, 0.43, -0.62],
      size: [0.11, 0.13, 0.11],
      color: "#fafafa",
      joint: "armRight",
      prop: "cup",
    },
    {
      part: "folder",
      offset: [0, 0.6, -0.5],
      size: [0.3, 0.02, 0.36],
      color: "#f4f1e8",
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

const HEAD_PARTS = [
  "head",
  "hair",
  "eye",
  "pupil",
  "brow",
  "mouth",
  "nose",
  "ear",
  "glasses",
  "cap",
];

/** Les pièces qui suivent la tête : crâne, visage, cheveux et accessoire. */
export const isHeadPart = (part: string): boolean =>
  HEAD_PARTS.some((name) => part === name || part.startsWith(`${name}-`)) ||
  part.startsWith("headset");

/** Jambes pliées et leurs chaussures : remplacées par les jambes tendues quand l'agent est debout. */
const isSeatedLeg = (part: string): boolean => part === "leg" || part === "shoe";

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
    return { ...part, joint, ...(isSeatedLeg(part.part) ? { stance: "seated" as const } : {}) };
  });
  return [...body, ...standingLegs(), ...propParts()];
}

/** Visage sur le devant de la tête (-Z) : yeux, sourcils, nez, bouche et oreilles. */
function faceParts(skin: string, hairColor: string): LocalPart[] {
  return [
    ...[-0.062, 0.062].flatMap((x): LocalPart[] => [
      {
        part: "eye",
        shape: "sphere",
        offset: [x, 0.755, -0.146],
        size: [0.056, 0.05, 0.03],
        color: "#ffffff",
      },
      { part: "pupil", offset: [x, 0.753, -0.164], size: [0.024, 0.03, 0.01], color: "#171212" },
      {
        part: "brow",
        offset: [x, 0.8, -0.156],
        size: [0.062, 0.016, 0.014],
        color: shade(hairColor, 0.8),
      },
    ]),
    {
      part: "nose",
      shape: "sphere",
      offset: [0, 0.715, -0.162],
      size: [0.036, 0.044, 0.04],
      color: shade(skin, 0.92),
    },
    { part: "mouth", offset: [0, 0.665, -0.143], size: [0.062, 0.014, 0.012], color: "#8b4a3f" },
    ...[-0.152, 0.152].map((x): LocalPart => ({
      part: "ear",
      shape: "sphere",
      offset: [x, 0.735, 0],
      size: [0.04, 0.08, 0.06],
      color: skin,
    })),
  ];
}

/** Calotte commune, puis ce qui fait la silhouette de la coiffure. */
function hairParts(style: AgentLook["hairStyle"], color: string): LocalPart[] {
  const tuft = (
    part: string,
    offset: [number, number, number],
    size: [number, number, number],
  ): LocalPart => ({ part, shape: "sphere", offset, size, color });
  const cap: LocalPart = {
    part: "hair",
    shape: "hemisphere",
    offset: [0, 0.855, 0.015],
    size: [0.33, 0.17, 0.33],
    color,
  };
  const nape = tuft("hair-nape", [0, 0.775, 0.065], [0.31, 0.22, 0.2]);
  switch (style) {
    case "short":
      return [cap, nape];
    case "curly":
      return [
        cap,
        nape,
        ...(
          [
            [-0.1, 0.9, -0.07],
            [0.02, 0.93, -0.09],
            [0.11, 0.89, -0.05],
            [-0.11, 0.91, 0.07],
            [0.09, 0.92, 0.08],
            [0, 0.95, 0.02],
          ] as const
        ).map(([x, y, z]) => tuft("hair-curl", [x, y, z], [0.13, 0.12, 0.13])),
      ];
    case "bun":
      return [cap, nape, tuft("hair-bun", [0, 0.97, 0.1], [0.15, 0.15, 0.15])];
    case "long":
      return [cap, nape, tuft("hair-long", [0, 0.64, 0.11], [0.32, 0.34, 0.13])];
  }
}

/** Barre inclinée reliant deux points : un segment de bras. */
function limb(
  part: string,
  from: [number, number, number],
  to: [number, number, number],
  thickness: number,
  color: string,
): LocalPart {
  // Pièce orientée le long de Z, inclinée par Rx · Ry (l'ordre de `writePartMatrix`).
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  const length = Math.hypot(...d);
  const sign = d[2] < 0 ? -1 : 1;
  const [x, y, z] = [(sign * d[0]) / length, (sign * d[1]) / length, (sign * d[2]) / length];
  return {
    part,
    offset: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    size: [thickness, thickness, length],
    color,
    rotation: { x: Math.atan2(-y, z), y: Math.asin(x) },
  };
}

/** Bras coudé : épaule, bras, coude, avant-bras et main ; `side` : -1 à gauche, 1 à droite. */
function armParts(side: -1 | 1, color: string, skin: string, thickness: number): LocalPart[] {
  const name = side < 0 ? "arm-left" : "arm-right";
  const shoulder: [number, number, number] = [side * 0.21, 0.45, 0.01];
  const elbow: [number, number, number] = [side * 0.29, 0.25, -0.2];
  const wrist: [number, number, number] = [side * 0.23, 0.31, -0.55];
  const joint = (part: string, offset: [number, number, number]): LocalPart => ({
    part,
    shape: "sphere",
    offset,
    size: [thickness, thickness, thickness],
    color,
  });
  return [
    limb(name, shoulder, elbow, thickness, color),
    joint(`${name}-shoulder`, shoulder),
    joint(`${name}-elbow`, elbow),
    limb(`${name}-forearm`, elbow, wrist, thickness * 0.9, shade(color, 1.08)),
    {
      part: `${name}-hand`,
      shape: "sphere",
      offset: [side * 0.22, 0.32, -0.6],
      size: [0.095, 0.08, 0.11],
      color: skin,
    },
  ];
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
    { part: "torso", shape: "sphere", offset: [0, 0.31, 0], size: [0.43, 0.62, 0.31], color },
    { part: "hips", offset: [0, 0.1, 0], size: [0.34, 0.16, 0.26], color: shade(color, 0.85) },
    ...[-0.045, 0.045].map((x): LocalPart => ({
      part: "collar",
      offset: [x, 0.53, -0.115],
      size: [0.06, 0.07, 0.03],
      color: "#f8fafc",
    })),
    {
      part: "neck",
      shape: "sphere",
      offset: [0, 0.6, 0],
      size: [0.11, 0.12, 0.11],
      color: skinColor,
    },
    {
      part: "head",
      shape: "sphere",
      offset: [0, 0.74, -0.01],
      size: [0.3, 0.32, 0.3],
      color: skinColor,
    },
    ...faceParts(skinColor, hairColor),
    ...hairParts(look.hairStyle, hairColor),
    ...accessoryParts(look),
    ...armParts(-1, color, skinColor, 0.115),
    ...armParts(1, color, skinColor, 0.115),
    { part: "leg", offset: [-0.1, 0.07, -0.2], size: [0.16, 0.14, 0.44], color: PANTS },
    { part: "leg", offset: [0.1, 0.07, -0.2], size: [0.16, 0.14, 0.44], color: PANTS },
    { part: "leg", offset: [-0.1, -0.22, -0.4], size: [0.14, 0.5, 0.14], color: PANTS },
    { part: "leg", offset: [0.1, -0.22, -0.4], size: [0.14, 0.5, 0.14], color: PANTS },
    ...[-0.1, 0.1].map((x): LocalPart => ({
      part: "shoe",
      offset: [x, -0.49, -0.44],
      size: [0.15, 0.08, 0.24],
      color: "#16181d",
    })),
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
    { part: "torso", shape: "sphere", offset: [0, 0.31, 0], size: [0.47, 0.66, 0.32], color: SUIT },
    { part: "shirt", offset: [0, 0.4, -0.156], size: [0.14, 0.4, 0.01], color: SHIRT },
    { part: "tie", offset: [0, 0.37, -0.164], size: [0.05, 0.34, 0.01], color: TIE },
    {
      part: "head",
      shape: "sphere",
      offset: [0, 0.74, -0.01],
      size: [0.3, 0.32, 0.3],
      color: SKIN,
    },
    ...faceParts(SKIN, hairColor),
    ...hairParts("short", hairColor),
    ...armParts(-1, SUIT, SKIN, 0.125),
    ...armParts(1, SUIT, SKIN, 0.125),
    { part: "leg", offset: [-0.1, 0.07, -0.2], size: [0.17, 0.14, 0.44], color: SUIT },
    { part: "leg", offset: [0.1, 0.07, -0.2], size: [0.17, 0.14, 0.44], color: SUIT },
    { part: "leg", offset: [-0.1, -0.22, -0.4], size: [0.15, 0.5, 0.15], color: SUIT },
    { part: "leg", offset: [0.1, -0.22, -0.4], size: [0.15, 0.5, 0.15], color: SUIT },
    { part: "shoe", offset: [-0.1, -0.5, -0.44], size: [0.16, 0.08, 0.28], color: SHOES },
    { part: "shoe", offset: [0.1, -0.5, -0.44], size: [0.16, 0.08, 0.28], color: SHOES },
  ];
}
