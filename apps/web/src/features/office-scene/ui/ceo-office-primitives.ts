import { WALL_HEIGHT } from "../domain/building-grid";
import { CEO_SCREEN_THICKNESS, CEO_WEST_BAYS, roomFurnitureOf } from "../domain/ceo-office";
import { ceoScreenDigits } from "../domain/ceo-screen";
import type { FloorPlan, PlacedRoom } from "../domain/floor-plan";
import { placeParts, type LocalPart, type Primitive } from "./primitives";

const WALL_THICKNESS = 0.15;
const SKY = "#bfe6fb";
const FRAME = "#ffffff";
const SKYLINE_COLORS = ["#8aa5c4", "#7893b4", "#9db4cf"] as const;
/** Hauteurs (m) des immeubles de la vue sur la ville, répétées d'une baie à l'autre. */
const SKYLINE_HEIGHTS = [0.7, 1.3, 0.95, 1.6, 0.8, 1.15, 1.0] as const;
const GLASS_BOTTOM = 0.45;
const GLASS_HEIGHT = WALL_HEIGHT - 0.8;
const GLASS_CENTER_Y = GLASS_BOTTOM + GLASS_HEIGHT / 2;
const SCREEN_DIGIT_COLOR = "#7cf5c4";
/** Étendue des chiffres sur l'écran mural (le repère des segments est [-1, 1] × [-0,5, 0,5]). */
const DIGIT_SCALE = { x: 1.7, y: 1.4 } as const;

const box = (
  part: string,
  position: [number, number, number],
  size: [number, number, number],
  color: string,
  emissive = false,
): Primitive => ({ part, shape: "box", emissive, position, rotationY: 0, size, color });

/**
 * Une baie vitrée sur un mur du fond : `length` de verre émissif (le ciel) entre deux montants, et la
 * silhouette de la ville dessinée dessus par quelques immeubles plats. `along` : axe du mur (x pour le
 * mur nord, z pour le mur ouest) ; `at` : position du centre de la baie le long du mur ; `face` :
 * coordonnée de la face intérieure du mur sur l'autre axe.
 */
function bay(
  axis: "x" | "z",
  at: number,
  face: number,
  length: number,
  index: number,
): Primitive[] {
  /** Pièce posée à `along` du centre de la baie, `depth` devant la face du mur (dans la pièce). */
  const piece = (
    part: string,
    along: number,
    y: number,
    depth: number,
    size: number,
    up: number,
    thick: number,
    color: string,
    emissive = false,
  ): Primitive =>
    axis === "x"
      ? box(part, [at + along, y, face + depth], [size, up, thick], color, emissive)
      : box(part, [face + depth, y, at + along], [thick, up, size], color, emissive);
  const out: Primitive[] = [
    piece("bay-glass", 0, GLASS_CENTER_Y, 0.03, length, GLASS_HEIGHT, 0.02, SKY, true),
    piece("bay-frame", -length / 2, GLASS_CENTER_Y, 0.04, 0.14, GLASS_HEIGHT + 0.14, 0.05, FRAME),
    piece("bay-frame", length / 2, GLASS_CENTER_Y, 0.04, 0.14, GLASS_HEIGHT + 0.14, 0.05, FRAME),
    piece("bay-frame", 0, GLASS_BOTTOM, 0.04, length, 0.1, 0.05, FRAME),
    piece("bay-frame", 0, GLASS_BOTTOM + GLASS_HEIGHT, 0.04, length, 0.1, 0.05, FRAME),
  ];
  // La ville : trois immeubles par baie, posés au bas du verre, légèrement devant.
  const width = length / 3;
  for (let i = 0; i < 3; i += 1) {
    const height = SKYLINE_HEIGHTS[(index * 3 + i) % SKYLINE_HEIGHTS.length]!;
    out.push(
      piece(
        "skyline",
        (i - 1) * width,
        GLASS_BOTTOM + 0.05 + height / 2,
        0.045,
        width * 0.86,
        height,
        0.02,
        SKYLINE_COLORS[(index + i) % SKYLINE_COLORS.length]!,
      ),
    );
  }
  return out;
}

/** Baies d'un mur du fond : réparties sur toute sa longueur utile, en panneaux d'environ 5 m. */
function bays(room: PlacedRoom, side: "north" | "west"): Primitive[] {
  const { x: cx, z: cz } = room.center;
  const { width, depth } = room.room;
  const T = WALL_THICKNESS;
  if (side === "north") {
    const span = width - 2;
    const count = Math.max(1, Math.round(span / 5.4));
    const length = span / count;
    return Array.from({ length: count }, (_, i) =>
      bay("x", cx - span / 2 + length * (i + 0.5), cz - depth / 2 + T, length, i),
    ).flat();
  }
  // Mur ouest : la moitié nord (côté fond) est vitrée, le reste porte l'écran mural.
  const span = CEO_WEST_BAYS.maxZ - CEO_WEST_BAYS.minZ;
  const count = Math.max(1, Math.round(span / 5.4));
  const length = span / count;
  const start = cz + CEO_WEST_BAYS.minZ;
  return Array.from({ length: count }, (_, i) =>
    bay("z", start + length * (i + 0.5), cx - width / 2 + T, length, i + 2),
  ).flat();
}

/** Chiffres lumineux sur l'écran mural : le nombre de tâches réparties aujourd'hui. */
function screenDigits(room: PlacedRoom, distributedToday: number): Primitive[] {
  const screen = roomFurnitureOf(room).find(
    (item) => item.kind === "wall-screen" || item.kind === "standing-screen",
  );
  if (!screen) return [];
  const parts: LocalPart[] = ceoScreenDigits(distributedToday).map((segment) => ({
    part: "screen-digit",
    emissive: true,
    offset: [
      segment.x * DIGIT_SCALE.x,
      1.75 + segment.y * DIGIT_SCALE.y,
      CEO_SCREEN_THICKNESS / 2 + 0.035,
    ],
    size: [segment.w * DIGIT_SCALE.x, segment.h * DIGIT_SCALE.y, 0.02],
    color: SCREEN_DIGIT_COLOR,
  }));
  return placeParts(
    { x: room.center.x + screen.x, z: room.center.z + screen.z },
    screen.rotationY,
    parts,
  );
}

/**
 * Habillage propre au bureau du CEO (#89) : grandes baies vitrées sur ses murs du fond (là où le mur
 * existe) avec la vue sur la ville. Aucune pièce pour un bureau standard. Fixe : les chiffres de l'écran
 * sont à part (`buildCeoScreenDigits`), pour que leur changement ne reconstruise pas ces lots.
 */
export function buildCeoDecorPrimitives(plan: FloorPlan): Primitive[] {
  return plan.rooms
    .filter((room) => room.kind === "ceo")
    .flatMap((room) => [
      ...(room.backWalls.north ? bays(room, "north") : []),
      ...(room.backWalls.west ? bays(room, "west") : []),
    ]);
}

/** Les chiffres lumineux de l'écran mural : une pièce émissive par segment allumé, à renouveler seuls. */
export function buildCeoScreenDigits(plan: FloorPlan, distributedToday: number): Primitive[] {
  return plan.rooms
    .filter((room) => room.kind === "ceo")
    .flatMap((room) => screenDigits(room, distributedToday));
}
