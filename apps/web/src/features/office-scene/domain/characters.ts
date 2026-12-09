import type { PlacedWorkstation } from "./floor-plan";

/** Décalage de la chaise derrière le bureau (repère du poste : +Z, côté opposé à l'écran). */
export const CHAIR_OFFSET_Z = 0.95;
/** Hauteur du dessus de l'assise : le pivot du personnage (les hanches). */
export const SEAT_TOP_Y = 0.54;

/**
 * Personnage assis : tout ce qu'il faut pour le dessiner et, plus tard (#8), l'animer. `pivot` est
 * le point fixe (hanches, sur l'assise) autour duquel les pièces sont placées ; `rotationY` est le
 * cap (son avant est -Z local, vers l'écran).
 */
export interface PlacedCharacter {
  agentId: string;
  color: string;
  hairColor: string;
  pivot: { x: number; y: number; z: number };
  rotationY: number;
  /** Le CEO (#89) : tenue distinctive, dessiné et animé à part (pas dans les instances). */
  ceo?: true;
}

const HAIR_COLORS = ["#2b1d14", "#4a2f1d", "#1c1c24", "#7a4b25", "#a9743a", "#5a3a52"];

/** Cheveux déterministes (hachage de l'identifiant) : stables d'un rendu à l'autre. */
export function hairColorFor(agentId: string): string {
  let hash = 0;
  for (const char of agentId) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return HAIR_COLORS[hash % HAIR_COLORS.length]!;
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
