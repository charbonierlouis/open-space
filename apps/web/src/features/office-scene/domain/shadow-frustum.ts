import type { Footprint } from "./floor-plan";

/** Direction de la lumière du soleil (vers l'avant-droit, en hauteur), non normalisée. */
const LIGHT_DIRECTION: readonly [number, number, number] = [10, 16, 8];
/** Marge autour de l'emprise (murs, meubles), en unités de scène. */
const MARGIN = 4;
/** Hauteur maximale à couvrir au-dessus du sol (murs). */
const MAX_HEIGHT = 6;
const NEAR = 1;

/** Caméra d'ombre orthographique (centrée sur l'origine, où l'étage est recentré) et position de la lumière. */
export interface ShadowFrustum {
  position: [number, number, number];
  /** Demi-côté du carré couvert (gauche = -halfSize, droite = +halfSize, etc.). */
  halfSize: number;
  near: number;
  far: number;
}

/**
 * Frustum d'ombre qui couvre tout l'étage : la sphère englobant l'emprise (et la hauteur des
 * murs) tient dans le carré, et la lumière est assez loin pour que tout se trouve entre les plans
 * proche et lointain, quelle que soit la taille de l'étage.
 */
export function computeShadowFrustum(footprint: Footprint): ShadowFrustum {
  const width = footprint.maxX - footprint.minX;
  const depth = footprint.maxZ - footprint.minZ;
  const radius = Math.hypot(width / 2, depth / 2, MAX_HEIGHT / 2) + MARGIN;
  const length = Math.hypot(...LIGHT_DIRECTION);
  const distance = radius + NEAR + 1;
  const scale = distance / length;
  return {
    position: [LIGHT_DIRECTION[0] * scale, LIGHT_DIRECTION[1] * scale, LIGHT_DIRECTION[2] * scale],
    halfSize: radius,
    near: NEAR,
    far: distance + radius,
  };
}
