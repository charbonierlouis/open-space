import type { Ambiance } from "../domain/ambiance";
import { isSameSlot, type FloorSlot } from "../domain/floor-slot";

/** Demi-dimensions du losange d'une cellule dans le plan (rapport 2 : 1, comme l'isométrie de la scène). */
export const PLAN_CELL = { halfWidth: 44, halfHeight: 22 } as const;
const PADDING = 14;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Une pièce existante (occupée) du plan. */
export interface PlanRoom {
  readonly slot: FloorSlot;
  readonly name: string;
  readonly ambiance: Ambiance;
}

export type PlanCellKind = "room" | "free" | "chosen";

export interface PlanCell {
  readonly kind: PlanCellKind;
  readonly slot: FloorSlot;
  readonly center: Point;
  /** Sommets du losange (« x,y x,y x,y x,y »), pour `<polygon points>`. */
  readonly points: string;
  readonly name?: string;
  readonly ambiance?: Ambiance;
}

/** Porte vers une voisine : un segment posé au milieu du côté commun. */
export interface PlanDoor {
  readonly from: Point;
  readonly to: Point;
}

export interface FloorPlan {
  readonly viewBox: { minX: number; minY: number; width: number; height: number };
  /** Du fond vers l'avant (le plus éloigné de la caméra d'abord) : ordre de peinture. */
  readonly cells: readonly PlanCell[];
  readonly doors: readonly PlanDoor[];
}

/**
 * Projection isométrique du centre d'une cellule, comme la scène : `x` croît vers la droite et le
 * bas, `y` vers la gauche et le bas.
 */
export function slotCenter({ x, y }: FloorSlot): Point {
  return {
    x: (x - y) * PLAN_CELL.halfWidth + 0,
    y: (x + y) * PLAN_CELL.halfHeight + 0,
  };
}

function diamond(center: Point): string {
  const { halfWidth: w, halfHeight: h } = PLAN_CELL;
  return [
    [center.x, center.y - h],
    [center.x + w, center.y],
    [center.x, center.y + h],
    [center.x - w, center.y],
  ]
    .map(([x, y]) => `${x},${y}`)
    .join(" ");
}

const NEIGHBOURS: readonly FloorSlot[] = [
  { x: 0, y: -1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
];

/** Porte au milieu du côté commun de deux cellules voisines : un demi-côté, centré. */
function doorBetween(a: FloorSlot, b: FloorSlot): PlanDoor {
  const from = slotCenter(a);
  const to = slotCenter(b);
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const delta = { x: to.x - from.x, y: to.y - from.y };
  // Le côté commun est perpendiculaire au trait entre les centres, aux proportions du losange.
  const side = {
    x: (-delta.y * PLAN_CELL.halfWidth) / PLAN_CELL.halfHeight / 4,
    y: (delta.x * PLAN_CELL.halfHeight) / PLAN_CELL.halfWidth / 4,
  };
  return {
    from: { x: middle.x - side.x, y: middle.y - side.y },
    to: { x: middle.x + side.x, y: middle.y + side.y },
  };
}

/**
 * Modèle du plan miniature de l'étage : un losange par pièce et par emplacement libre, du fond vers
 * l'avant ; l'emplacement `chosen` (s'il est bien libre) est marqué et relié par une porte à chacune
 * de ses pièces voisines. Aucune dépendance au DOM : le SVG ne fait que dessiner ce modèle.
 */
export function buildFloorPlan(
  rooms: readonly PlanRoom[],
  free: readonly FloorSlot[],
  chosen: FloorSlot | null,
): FloorPlan {
  const chosenSlot = chosen && free.find((slot) => isSameSlot(slot, chosen));
  const cells: PlanCell[] = [
    ...rooms.map((room): PlanCell => {
      const center = slotCenter(room.slot);
      return {
        kind: "room",
        slot: room.slot,
        center,
        points: diamond(center),
        name: room.name,
        ambiance: room.ambiance,
      };
    }),
    ...free.map((slot): PlanCell => {
      const center = slotCenter(slot);
      const kind = chosenSlot && isSameSlot(slot, chosenSlot) ? "chosen" : "free";
      return { kind, slot, center, points: diamond(center) };
    }),
  ].sort((a, b) => a.slot.x + a.slot.y - (b.slot.x + b.slot.y) || a.slot.y - b.slot.y);

  const doors = chosenSlot
    ? NEIGHBOURS.flatMap(({ x, y }) => {
        const neighbour = { x: chosenSlot.x + x, y: chosenSlot.y + y };
        return rooms.some((room) => isSameSlot(room.slot, neighbour))
          ? [doorBetween(chosenSlot, neighbour)]
          : [];
      })
    : [];

  // Plan vide (aucune pièce ni emplacement) : une cellule seule, pour garder une boîte de vue valide.
  const xs = (cells.length > 0 ? cells : [{ center: { x: 0, y: 0 } }]).flatMap((cell) => [
    cell.center.x - PLAN_CELL.halfWidth,
    cell.center.x + PLAN_CELL.halfWidth,
  ]);
  const ys = (cells.length > 0 ? cells : [{ center: { x: 0, y: 0 } }]).flatMap((cell) => [
    cell.center.y - PLAN_CELL.halfHeight,
    cell.center.y + PLAN_CELL.halfHeight,
  ]);
  const minX = Math.min(...xs) - PADDING;
  const minY = Math.min(...ys) - PADDING;
  return {
    viewBox: {
      minX,
      minY,
      width: Math.max(...xs) + PADDING - minX,
      height: Math.max(...ys) + PADDING - minY,
    },
    cells,
    doors,
  };
}
