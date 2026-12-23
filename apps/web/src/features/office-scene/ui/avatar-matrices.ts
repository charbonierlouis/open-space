import type { AgentPose } from "../domain/agent-pose";
import type { PlacedCharacter } from "../domain/characters";
import {
  AGENT_HIPS,
  AGENT_NECK,
  AGENT_SHOULDERS,
  avatarPartsOf,
  type AvatarPart,
} from "./character-primitives";
import type { Shape } from "./primitives";

// Matrices 3×3 en ligne (row-major), tampons réutilisés : aucune allocation par pièce ni par image.
const CAP = new Float64Array(9);
const JOINT = new Float64Array(9);
const SPIN = new Float64Array(9);
const TILT = new Float64Array(9);
const PART = new Float64Array(9);
const STEP = new Float64Array(9);
const LINEAR = new Float64Array(9);

function rotationX(out: Float64Array, angle: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[0] = 1;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = c;
  out[5] = -s;
  out[6] = 0;
  out[7] = s;
  out[8] = c;
}

function rotationY(out: Float64Array, angle: number): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[0] = c;
  out[1] = 0;
  out[2] = s;
  out[3] = 0;
  out[4] = 1;
  out[5] = 0;
  out[6] = -s;
  out[7] = 0;
  out[8] = c;
}

/** `out = a · b` (`out` distinct de `a` et `b`). */
function multiply(out: Float64Array, a: Float64Array, b: Float64Array): void {
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] =
        a[row * 3]! * b[col]! + a[row * 3 + 1]! * b[3 + col]! + a[row * 3 + 2]! * b[6 + col]!;
    }
  }
}

/** Accessoire affiché dans la pose courante, jambes selon qu'il est assis ou debout ; le reste est toujours visible. */
export const partVisible = (part: AvatarPart, pose: AgentPose): boolean =>
  (part.prop === undefined || pose[part.prop]) &&
  (part.stance === undefined || (part.stance === "standing") === pose.standing);

/**
 * Écrit à `out[at .. at + 15]` la matrice monde (colonnes, comme `Matrix4.elements`) d'une pièce :
 * pivot × cap × articulation (cou, épaule ou hanche) × rotation de pose × pièce (décalage, inclinaison, taille).
 * Une pièce masquée par la pose est écrite à l'échelle nulle. Pure, sans allocation : appelée pour les
 * seules instances animées, à chaque image qu'elles demandent.
 */
export function writePartMatrix(
  out: { [index: number]: number },
  at: number,
  character: Pick<PlacedCharacter, "pivot" | "rotationY">,
  part: AvatarPart,
  pose: AgentPose,
): void {
  rotationY(CAP, character.rotationY);
  let jx = 0;
  let jy = 0;
  let jz = 0;
  if (part.joint === "fixed") {
    rotationX(JOINT, 0);
  } else if (part.joint === "head") {
    [jx, jy, jz] = AGENT_NECK;
    rotationX(SPIN, -pose.headPitch);
    rotationY(TILT, pose.headYaw);
    multiply(JOINT, SPIN, TILT);
  } else if (part.joint === "legLeft" || part.joint === "legRight") {
    const left = part.joint === "legLeft";
    [jx, jy, jz] = AGENT_HIPS[left ? "left" : "right"];
    rotationX(JOINT, left ? pose.legLeftPitch : pose.legRightPitch);
  } else {
    [jx, jy, jz] = AGENT_SHOULDERS[part.joint === "armLeft" ? "left" : "right"];
    rotationX(JOINT, part.joint === "armLeft" ? pose.armLeftPitch : pose.armRightPitch);
  }
  // Décalage de la pièce autour de l'articulation, puis cap et pivot.
  const dx = part.offset[0] - jx;
  const dy = part.offset[1] - jy;
  const dz = part.offset[2] - jz;
  const vx = JOINT[0]! * dx + JOINT[1]! * dy + JOINT[2]! * dz + jx;
  const vy = JOINT[3]! * dx + JOINT[4]! * dy + JOINT[5]! * dz + jy;
  const vz = JOINT[6]! * dx + JOINT[7]! * dy + JOINT[8]! * dz + jz;
  const tx = character.pivot.x + CAP[0]! * vx + CAP[1]! * vy + CAP[2]! * vz;
  const ty = character.pivot.y + CAP[3]! * vx + CAP[4]! * vy + CAP[5]! * vz;
  const tz = character.pivot.z + CAP[6]! * vx + CAP[7]! * vy + CAP[8]! * vz;
  // Partie linéaire : cap × articulation × inclinaison propre.
  rotationX(SPIN, part.rotation?.x ?? 0);
  rotationY(TILT, part.rotation?.y ?? 0);
  multiply(PART, SPIN, TILT);
  multiply(STEP, CAP, JOINT);
  multiply(LINEAR, STEP, PART);
  const visible = partVisible(part, pose);
  for (let col = 0; col < 3; col++) {
    const scale = part.size[col]!;
    out[at + col * 4] = visible ? LINEAR[col]! * scale : 0;
    out[at + col * 4 + 1] = visible ? LINEAR[3 + col]! * scale : 0;
    out[at + col * 4 + 2] = visible ? LINEAR[6 + col]! * scale : 0;
    out[at + col * 4 + 3] = 0;
  }
  out[at + 12] = tx;
  out[at + 13] = ty;
  out[at + 14] = tz;
  out[at + 15] = 1;
}

/** Les pièces de même forme et même matériau, de tous les agents : un `InstancedMesh`. */
export interface AvatarGroup {
  shape: Shape;
  emissive: boolean;
  /** `character` : indice de l'agent dans la liste donnée à `layoutAvatars`. */
  items: { character: number; part: AvatarPart }[];
}

const SHAPE_ORDER: readonly Shape[] = ["box", "sphere", "hemisphere", "cylinder"];

/**
 * Regroupe les pièces de tous les avatars par forme et matériau (éclairé ou émissif), dans l'ordre des
 * agents : au plus 5 groupes, donc 5 appels de dessin, que l'étage compte 1 ou 50 agents.
 */
export function layoutAvatars(
  characters: readonly Pick<
    PlacedCharacter,
    "color" | "hairColor" | "skinColor" | "accessory" | "hairStyle"
  >[],
): AvatarGroup[] {
  const groups = new Map<string, AvatarGroup>();
  characters.forEach((character, index) => {
    for (const part of avatarPartsOf(character)) {
      const shape = part.shape ?? "box";
      const emissive = part.emissive === true;
      const key = `${shape}:${emissive}`;
      let group = groups.get(key);
      if (!group) {
        group = { shape, emissive, items: [] };
        groups.set(key, group);
      }
      group.items.push({ character: index, part });
    }
  });
  return [...groups.values()].sort(
    (a, b) =>
      SHAPE_ORDER.indexOf(a.shape) - SHAPE_ORDER.indexOf(b.shape) ||
      Number(a.emissive) - Number(b.emissive),
  );
}
