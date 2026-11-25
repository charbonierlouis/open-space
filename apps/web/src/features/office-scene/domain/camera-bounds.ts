import type { RoomDimensions } from "./room";

/** Intervalle fermé de valeurs, avec une valeur de départ. */
export interface BoundedRange {
  min: number;
  max: number;
  default: number;
}

/** Emprise (plan XZ) dans laquelle la cible de la caméra peut être déplacée (pan). */
export interface PanLimits {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Bornes de la caméra isométrique orthographique. Angles en radians, repère à Y vers le haut :
 * l'azimut est mesuré autour de Y depuis l'axe +Z, le polaire depuis l'axe +Y.
 */
export interface CameraBounds {
  /** Facteur de zoom orthographique (pixels par unité de scène). */
  zoom: BoundedRange;
  pan: PanLimits;
  /** Rotation limitée à ± `MAX_AZIMUTH_DELTA` autour de la vue isométrique (45°). */
  azimuth: BoundedRange;
  /** Fixe (`min === max`) : l'élévation isométrique ne change pas. */
  polar: BoundedRange;
}

/** Amplitude de rotation permise de part et d'autre de la vue par défaut : 45°. */
export const MAX_AZIMUTH_DELTA = Math.PI / 4;
/** Azimut isométrique : la caméra regarde la pièce par un coin (x = z). */
export const ISOMETRIC_AZIMUTH = Math.PI / 4;
/** Angle polaire isométrique : élévation arctan(1/√2) ≈ 35,26°, soit polaire = arccos(1/√3). */
export const ISOMETRIC_POLAR = Math.acos(1 / Math.sqrt(3));

const ZOOM = { min: 20, default: 50, max: 160 };
/** Part de la fenêtre occupée par la pièce au cadrage initial. */
const FIT_MARGIN = 0.9;

export function computeCameraBounds(room: RoomDimensions): CameraBounds {
  return {
    zoom: { ...ZOOM },
    pan: {
      minX: -room.width / 2,
      maxX: room.width / 2,
      minZ: -room.depth / 2,
      maxZ: room.depth / 2,
    },
    azimuth: {
      min: ISOMETRIC_AZIMUTH - MAX_AZIMUTH_DELTA,
      max: ISOMETRIC_AZIMUTH + MAX_AZIMUTH_DELTA,
      default: ISOMETRIC_AZIMUTH,
    },
    polar: { min: ISOMETRIC_POLAR, max: ISOMETRIC_POLAR, default: ISOMETRIC_POLAR },
  };
}

export function clampToRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Décalage `{dx, dz}` à appliquer à la cible de la caméra pour la ramener dans l'emprise (nul si
 * elle y est déjà). Le même décalage s'applique à la caméra : la vue se translate sans tourner.
 */
export function panCorrection(
  target: { x: number; z: number },
  limits: PanLimits,
): { dx: number; dz: number } {
  return {
    dx: clampToRange(target.x, limits.minX, limits.maxX) - target.x,
    dz: clampToRange(target.z, limits.minZ, limits.maxZ) - target.z,
  };
}

/**
 * Zoom qui cadre toute la pièce (sol + murs) dans la fenêtre, vue isométrique par défaut, borné
 * par la plage de zoom autorisée.
 */
export function fitZoom(
  room: RoomDimensions,
  viewport: { width: number; height: number },
  range: Pick<BoundedRange, "min" | "max">,
): number {
  const diagonal = (room.width + room.depth) * Math.SQRT1_2;
  const projectedWidth = diagonal;
  const projectedHeight =
    diagonal * Math.sin(Math.PI / 2 - ISOMETRIC_POLAR) +
    room.wallHeight * Math.sin(ISOMETRIC_POLAR);
  const fit =
    FIT_MARGIN * Math.min(viewport.width / projectedWidth, viewport.height / projectedHeight);
  return clampToRange(fit, range.min, range.max);
}

/** Position `[x, y, z]` d'une caméra à `distance` de l'origine pour un azimut et un angle polaire. */
export function orbitPosition(
  azimuth: number,
  polar: number,
  distance: number,
): [number, number, number] {
  return [
    distance * Math.sin(polar) * Math.sin(azimuth),
    distance * Math.cos(polar),
    distance * Math.sin(polar) * Math.cos(azimuth),
  ];
}
