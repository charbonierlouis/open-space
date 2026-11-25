import type { Footprint } from "./floor-plan";

/** Distance minimale caméra-cible : celle d'une pièce seule. */
export const MIN_CAMERA_DISTANCE = 60;
/** Hauteur maximale à couvrir au-dessus du sol (murs, étiquettes). */
const MAX_HEIGHT = 8;
/** Marge de sécurité de part et d'autre de la sphère englobante. */
const MARGIN = 4;

/** Distance de la caméra à sa cible et plans proche / lointain de la caméra orthographique. */
export interface CameraClipping {
  distance: number;
  near: number;
  far: number;
}

/**
 * Plans de clipping qui couvrent tout l'étage : la cible pouvant être n'importe où dans l'emprise
 * (pan) et la caméra tourner autour d'elle, tout point de l'étage est à moins de la diagonale de
 * l'emprise (hauteur comprise) de la cible. La caméra est donc à plus que ce rayon, et les plans
 * proche et lointain l'encadrent, quelle que soit la taille de l'étage.
 */
export function computeCameraClipping(footprint: Footprint): CameraClipping {
  const width = footprint.maxX - footprint.minX;
  const depth = footprint.maxZ - footprint.minZ;
  const radius = Math.hypot(width, depth, MAX_HEIGHT) + MARGIN;
  const distance = Math.max(MIN_CAMERA_DISTANCE, radius + MARGIN);
  return { distance, near: distance - radius, far: distance + radius };
}
