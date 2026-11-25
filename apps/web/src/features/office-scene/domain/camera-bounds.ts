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

type Viewport = { width: number; height: number };

const isUsable = (viewport: Viewport) => viewport.width > 0 && viewport.height > 0;

/**
 * Zoom (non borné) qui cadre toute la pièce (sol + murs du fond) dans la fenêtre, vue isométrique
 * par défaut, cible au centre du sol. L'enveloppe projetée est asymétrique : au-dessus du centre
 * elle monte jusqu'au haut des murs (coin du fond), en dessous elle ne descend que jusqu'au coin
 * avant du sol. Comme la cible est au centre, la demi-hauteur à cadrer est le max des deux.
 */
function roomFitZoom(room: RoomDimensions, viewport: Viewport): number {
  const halfWidth = ((room.width + room.depth) * Math.SQRT1_2) / 2;
  const halfFloorDepth = halfWidth * Math.cos(ISOMETRIC_POLAR);
  const above = halfFloorDepth + room.wallHeight * Math.sin(ISOMETRIC_POLAR);
  const halfHeight = Math.max(above, halfFloorDepth);
  return FIT_MARGIN * Math.min(viewport.width / 2 / halfWidth, viewport.height / 2 / halfHeight);
}

/**
 * Zoom minimal des contrôles : `range.min`, abaissé si besoin pour que la pièce entière tienne
 * dans la fenêtre (téléphone étroit), de sorte que le dézoom permette toujours de la voir en entier.
 */
export function minZoomFor(
  room: RoomDimensions,
  viewport: Viewport,
  range: Pick<BoundedRange, "min" | "max">,
): number {
  if (!isUsable(viewport)) return range.min;
  return Math.min(range.min, roomFitZoom(room, viewport));
}

/**
 * Zoom qui cadre toute la pièce dans la fenêtre, borné par `minZoomFor` (dérivé de la fenêtre) et
 * le zoom maximal.
 */
export function fitZoom(
  room: RoomDimensions,
  viewport: Viewport,
  range: Pick<BoundedRange, "min" | "max">,
): number {
  if (!isUsable(viewport)) return range.min;
  return clampToRange(roomFitZoom(room, viewport), minZoomFor(room, viewport, range), range.max);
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
