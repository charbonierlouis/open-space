import { computeCameraBounds, fitZoom, minZoomFor, type CameraBounds } from "./camera-bounds";
import type { FloorPlan, Footprint } from "./floor-plan";
import type { RoomDimensions } from "./room";

/** Cadrage de la caméra : où elle regarde, avec quel zoom, et dans quelles bornes elle évolue. */
export interface Framing {
  /** Point du sol visé (plan XZ). */
  target: { x: number; z: number };
  zoom: number;
  /** Zoom minimal des contrôles (dérivé de la fenêtre : la zone cadrée reste visible en entier). */
  minZoom: number;
  bounds: CameraBounds;
}

/** Zone cadrée : emprise de la pièce ciblée, ou de l'étage (sans cible ou cible inconnue). */
function framingArea(plan: FloorPlan, focusedOfficeId: string | null): Footprint {
  const focused =
    focusedOfficeId === null ? undefined : plan.rooms.find((r) => r.officeId === focusedOfficeId);
  return focused
    ? {
        minX: focused.center.x - focused.room.width / 2,
        maxX: focused.center.x + focused.room.width / 2,
        minZ: focused.center.z - focused.room.depth / 2,
        maxZ: focused.center.z + focused.room.depth / 2,
      }
    : plan.footprint;
}

/**
 * Clé de contenu de la zone cadrée (emprise et hauteur des murs, sans la fenêtre) : un plan
 * reconstruit à l'identique, ou qui ne change que d'occupants, donne la même clé et ne doit pas
 * recadrer (la vue de l'utilisateur est conservée).
 */
export function framingAreaKey(plan: FloorPlan, focusedOfficeId: string | null): string {
  const { minX, maxX, minZ, maxZ } = framingArea(plan, focusedOfficeId);
  const wallHeight = plan.rooms[0]?.room.wallHeight ?? 0;
  return [minX, maxX, minZ, maxZ, wallHeight].join("|");
}

/**
 * Cadrage de la caméra : le bureau ciblé (emprise de sa pièce) ou, sans cible ou avec une cible
 * inconnue, l'étage entier. La zone cadrée est traitée comme une grande pièce centrée sur sa propre
 * emprise : on réutilise `computeCameraBounds` / `fitZoom` / `minZoomFor`, et le pan est décalé sur
 * le centre de la zone.
 */
export function computeFraming(
  plan: FloorPlan,
  focusedOfficeId: string | null,
  viewport: { width: number; height: number },
): Framing {
  const area = framingArea(plan, focusedOfficeId);

  const region: RoomDimensions = {
    width: area.maxX - area.minX,
    depth: area.maxZ - area.minZ,
    wallHeight: plan.rooms[0]?.room.wallHeight ?? 0,
  };
  const target = { x: (area.minX + area.maxX) / 2, z: (area.minZ + area.maxZ) / 2 };
  const base = computeCameraBounds(region);
  const bounds: CameraBounds = { ...base, pan: { ...area } };

  return {
    target,
    zoom: fitZoom(region, viewport, base.zoom),
    minZoom: minZoomFor(region, viewport, base.zoom),
    bounds,
  };
}
