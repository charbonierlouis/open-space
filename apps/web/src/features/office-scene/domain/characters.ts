import {
  accessoryFor,
  hairStyleFor,
  skinToneFor,
  stableHash,
  type Accessory,
  type HairStyle,
} from "./agent-look";
import type { PlacedWorkstation } from "./floor-plan";

/** Décalage de la chaise derrière le bureau (repère du poste : +Z, côté opposé à l'écran). */
export const CHAIR_OFFSET_Z = 0.95;
/** Hauteur du dessus de l'assise : le pivot du personnage (les hanches). */
export const SEAT_TOP_Y = 0.54;

/**
 * Personnage assis : tout ce qu'il faut pour le dessiner et l'animer (#8). `pivot` est
 * le point fixe (hanches, sur l'assise) autour duquel les pièces sont placées ; `rotationY` est le
 * cap (son avant est -Z local, vers l'écran).
 */
export interface PlacedCharacter {
  agentId: string;
  color: string;
  hairColor: string;
  /** Teint et accessoire (#8) : dérivés de l'identité, stables. La tenue est `color`. */
  skinColor: string;
  accessory: Accessory;
  /** Coiffure (#391), dérivée de l'identité comme le teint. */
  hairStyle: HairStyle;
  pivot: { x: number; y: number; z: number };
  rotationY: number;
  /** Le CEO (#89) : tenue distinctive, dessiné et animé à part (`CeoStageLayer`) ; les autres agents sont instanciés (`AgentAvatarLayer`, #8). */
  ceo?: true;
}

const HAIR_COLORS = ["#2b1d14", "#4a2f1d", "#1c1c24", "#7a4b25", "#a9743a", "#5a3a52"];

/** Cheveux déterministes (hachage de l'identifiant) : stables d'un rendu à l'autre. */
export function hairColorFor(agentId: string): string {
  return HAIR_COLORS[stableHash(agentId) % HAIR_COLORS.length]!;
}

/** Un personnage par poste occupé, assis sur la chaise, face à l'écran (même cap que le poste). */
export function placeCharacters(workstations: readonly PlacedWorkstation[]): PlacedCharacter[] {
  return workstations.flatMap((workstation) => {
    const { occupant } = workstation;
    if (!occupant) return [];
    const { rotationY } = workstation;
    // Rotation autour de Y (sens de Three) du décalage local (0, 0, CHAIR_OFFSET_Z).
    return [
      {
        agentId: occupant.id,
        color: occupant.color,
        hairColor: hairColorFor(occupant.id),
        skinColor: skinToneFor(occupant.id),
        accessory: accessoryFor(occupant.id),
        hairStyle: hairStyleFor(occupant.id),
        pivot: {
          x: workstation.position.x + CHAIR_OFFSET_Z * Math.sin(rotationY),
          y: SEAT_TOP_Y,
          z: workstation.position.z + CHAIR_OFFSET_Z * Math.cos(rotationY),
        },
        rotationY,
        ...(occupant.ceo ? { ceo: true as const } : {}),
      },
    ];
  });
}

/** Volume cliquable d'un agent assis : une boîte invisible de l'assise au-dessus de la tête. */
export interface HitVolume {
  readonly center: { readonly x: number; readonly y: number; readonly z: number };
  readonly size: { readonly x: number; readonly y: number; readonly z: number };
}

const HIT_WIDTH = 0.8;
const HIT_HEIGHT = 1.5;

/**
 * Zone du clic qui sélectionne l'agent : centrée sur son pivot (la boîte est carrée, donc valable quel
 * que soit le cap), de l'assise (un peu en dessous) au-dessus des cheveux ; plus étroite qu'un poste
 * pour ne pas voler les clics de la pièce autour.
 */
export function characterHitVolume(character: Pick<PlacedCharacter, "pivot">): HitVolume {
  const { pivot } = character;
  return {
    center: { x: pivot.x, y: pivot.y - 0.1 + HIT_HEIGHT / 2, z: pivot.z },
    size: { x: HIT_WIDTH, y: HIT_HEIGHT, z: HIT_WIDTH },
  };
}
