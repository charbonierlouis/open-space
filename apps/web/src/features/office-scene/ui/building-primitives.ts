import { CELL_DEPTH, CELL_WIDTH, DOOR_WIDTH, WALL_HEIGHT } from "../domain/building-grid";
import { roomStyleOf } from "../domain/ceo-office";
import { computeBuildingWalls } from "../domain/building-walls";
import type { FloorPlan, FreeCell, PlacedRoom } from "../domain/floor-plan";
import { shade, type Primitive } from "./primitives";

const FLOOR_THICKNESS = 0.2;
/** Taille d'un carreau (celle d'une cellule standard : 7 × 6 carreaux) et d'une lame de parquet. */
const TILE_WIDTH = CELL_WIDTH / 7;
const TILE_DEPTH = CELL_DEPTH / 6;
const WALL_THICKNESS = 0.15;
const PARTITION_HEIGHT = 0.9;
const PARTITION_THICKNESS = 0.12;
const BASEBOARD_HEIGHT = 0.18;
const DOOR_HEIGHT = 2.1;
const DOOR_WOOD = "#8a5a33";
/** Éclaircissement du sol de la pièce ciblée. */
const FOCUS_BRIGHTNESS = 1.1;

const box = (
  part: string,
  position: [number, number, number],
  size: [number, number, number],
  color: string,
  emissive = false,
): Primitive => ({ part, shape: "box", emissive, position, rotationY: 0, size, color });

/** Sol de la pièce : lames de parquet, bloc de moquette ou damier, dessus à y = 0, toute la cellule. */
export function buildFloorPrimitives(room: PlacedRoom, focused: boolean): Primitive[] {
  const { pattern, colors } = roomStyleOf(room).floor;
  const { width: W, depth: D } = room.room;
  const tint = (index: number) => {
    const color = colors[index % colors.length]!;
    return focused ? shade(color, FOCUS_BRIGHTNESS) : color;
  };
  const { x: cx, z: cz } = room.center;
  const y = -FLOOR_THICKNESS / 2;
  const floorBox = (x: number, z: number, width: number, depth: number, color: string) =>
    box("floor", [x, y, z], [width, FLOOR_THICKNESS, depth], color);

  if (pattern === "plain") return [floorBox(cx, cz, W, D, tint(0))];

  if (pattern === "planks") {
    // Lames le long de Z, chacune coupée en deux à une hauteur décalée d'une lame à l'autre.
    const count = Math.round(W);
    const plankWidth = W / count;
    return Array.from({ length: count }, (_, i) => {
      const x = cx - W / 2 + plankWidth * (i + 0.5);
      const cut = D * (i % 2 === 0 ? 0.4 : 0.6);
      const first = floorBox(x, cz - D / 2 + cut / 2, plankWidth, cut, tint(i));
      const second = floorBox(
        x,
        cz - D / 2 + cut + (D - cut) / 2,
        plankWidth,
        D - cut,
        tint(i + 1),
      );
      return [first, second];
    }).flat();
  }

  const columns = Math.round(W / TILE_WIDTH);
  const rows = Math.round(D / TILE_DEPTH);
  const tileWidth = W / columns;
  const tileDepth = D / rows;
  return Array.from({ length: columns * rows }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return floorBox(
      cx - W / 2 + tileWidth * (column + 0.5),
      cz - D / 2 + tileDepth * (row + 0.5),
      tileWidth,
      tileDepth,
      tint(column + row),
    );
  });
}

/**
 * Murs du bâtiment (règles dans `computeBuildingWalls`) : murs du fond avec plinthes, fenêtres et
 * néons selon l'ambiance, cloisons basses à porte (cadre et paillassons) entre voisines.
 */
export function buildWallPrimitives(plan: FloorPlan): Primitive[] {
  const walls = computeBuildingWalls(plan.rooms.map((room) => room.slot));
  const roomAt = new Map(plan.rooms.map((room) => [`${room.slot.x},${room.slot.y}`, room]));
  const wallKeys = new Set(walls.backWalls.map(({ slot, side }) => `${side}:${slot.x},${slot.y}`));
  const hasWall = (room: PlacedRoom, side: "north" | "west") =>
    wallKeys.has(`${side}:${room.slot.x},${room.slot.y}`);
  const out: Primitive[] = [];
  const H = WALL_HEIGHT;
  const T = WALL_THICKNESS;

  for (const { slot, side } of walls.backWalls) {
    const room = roomAt.get(`${slot.x},${slot.y}`)!;
    const style = roomStyleOf(room);
    const { x: cx, z: cz } = room.center;
    const { width: CW, depth: CD } = room.room;
    if (side === "north") {
      const west = hasWall(room, "west");
      const inner = cz - CD / 2 + T;
      out.push(box("wall-back", [cx, H / 2, cz - CD / 2 + T / 2], [CW, H, T], style.wallColor));
      out.push(
        box(
          "baseboard",
          [cx + (west ? T / 2 : 0), BASEBOARD_HEIGHT / 2, inner + 0.02],
          [CW - (west ? T : 0), BASEBOARD_HEIGHT, 0.04],
          style.baseboardColor,
        ),
      );
      if (style.windows) {
        for (const dx of [-3.6, 3.6]) {
          out.push(
            box("window-frame", [cx + dx, 1.75, inner + 0.015], [2.5, 1.4, 0.03], "#ffffff"),
          );
          out.push(
            box("window-glass", [cx + dx, 1.75, inner + 0.03], [2.2, 1.1, 0.02], "#cfeeff", true),
          );
        }
      }
      if (style.wallNeon) {
        out.push(
          box(
            "wall-neon",
            [cx, 2.5, inner + 0.03],
            [CW - 2, 0.08, 0.05],
            style.wallNeon.north,
            true,
          ),
        );
      }
    } else {
      const north = hasWall(room, "north");
      const length = CD - (north ? T : 0);
      const centerZ = cz + (north ? T / 2 : 0);
      const inner = cx - CW / 2 + T;
      out.push(
        box("wall-back", [cx - CW / 2 + T / 2, H / 2, centerZ], [T, H, length], style.wallColor),
      );
      out.push(
        box(
          "baseboard",
          [inner + 0.02, BASEBOARD_HEIGHT / 2, centerZ],
          [0.04, BASEBOARD_HEIGHT, length],
          style.baseboardColor,
        ),
      );
      if (style.windows) {
        for (const dz of [-2.6, 2.6]) {
          out.push(
            box("window-frame", [inner + 0.015, 1.75, cz + dz], [0.03, 1.4, 2.5], "#ffffff"),
          );
          out.push(
            box("window-glass", [inner + 0.03, 1.75, cz + dz], [0.02, 1.1, 2.2], "#cfeeff", true),
          );
        }
      }
      if (style.wallNeon) {
        out.push(
          box(
            "wall-neon",
            [inner + 0.03, 2.5, cz],
            [0.05, 0.08, CD - 2],
            style.wallNeon.west,
            true,
          ),
        );
      }
    }
  }

  for (const { from, direction } of walls.partitions) {
    const a = roomAt.get(`${from.x},${from.y}`)!;
    const color = roomStyleOf(a).wallColor;
    // Sur le côté commun (et non au milieu des centres : les deux pièces peuvent avoir des tailles
    // différentes le long de l'axe de la cloison perpendiculaire, le bureau du CEO étant plus grand).
    const x = direction === "east" ? a.center.x + a.room.width / 2 : a.center.x;
    const z = direction === "south" ? a.center.z + a.room.depth / 2 : a.center.z;
    // `along` : axe le long duquel court la cloison (Z pour une cloison entre voisines en X).
    const alongZ = direction === "east";
    const length = alongZ ? a.room.depth : a.room.width;
    const segment = (length - DOOR_WIDTH) / 2;
    const at = (along: number, across: number): [number, number] =>
      alongZ ? [x + across, z + along] : [x + along, z + across];
    const sized = (along: number, up: number, across: number): [number, number, number] =>
      alongZ ? [across, up, along] : [along, up, across];
    const place = (
      part: string,
      along: number,
      y: number,
      sizeAlong: number,
      up: number,
      thick: number,
      c: string,
      across = 0,
    ) => {
      const [px, pz] = at(along, across);
      out.push(box(part, [px, y, pz], sized(sizeAlong, up, thick), c));
    };
    for (const sign of [-1, 1]) {
      place(
        "partition",
        sign * (DOOR_WIDTH / 2 + segment / 2),
        PARTITION_HEIGHT / 2,
        segment,
        PARTITION_HEIGHT,
        PARTITION_THICKNESS,
        color,
      );
      place(
        "door-post",
        sign * (DOOR_WIDTH / 2),
        DOOR_HEIGHT / 2,
        0.14,
        DOOR_HEIGHT,
        0.14,
        DOOR_WOOD,
      );
      place("door-mat", 0, 0.015, DOOR_WIDTH - 0.5, 0.03, 1, "#9a3f2b", sign * 0.75);
    }
    place("door-lintel", 0, DOOR_HEIGHT + 0.07, DOOR_WIDTH + 0.14, 0.14, 0.16, DOOR_WOOD);
  }
  return out;
}

const DASH_LENGTH = 0.9;
const DASH_GAP = 0.5;
const DASH_THICKNESS = 0.14;
const DASH_INSET = 0.25;
const GHOST_FLOOR = "#3a3560";
const DASH_COLOR = "#b9b0ff";

/** Cellules libres : sol fantôme et tirets sur le pourtour (pas de mur), émissifs, au ras du sol. */
export function buildFreeCellPrimitives(cells: readonly FreeCell[]): Primitive[] {
  return cells.flatMap(({ center, room }) => {
    const spanX = room.width - 2 * DASH_INSET;
    const spanZ = room.depth - 2 * DASH_INSET;
    const countX = Math.floor((spanX + DASH_GAP) / (DASH_LENGTH + DASH_GAP));
    const countZ = Math.floor((spanZ + DASH_GAP) / (DASH_LENGTH + DASH_GAP));
    const offsetsFor = (span: number, count: number) => {
      const used = count * DASH_LENGTH + (count - 1) * DASH_GAP;
      return Array.from(
        { length: count },
        (_, i) => -span / 2 + (span - used) / 2 + DASH_LENGTH / 2 + i * (DASH_LENGTH + DASH_GAP),
      );
    };
    const xs = offsetsFor(spanX, countX);
    const zs = offsetsFor(spanZ, countZ);
    const out: Primitive[] = [
      box(
        "free-cell-floor",
        [center.x, 0.01, center.z],
        [room.width - 0.6, 0.02, room.depth - 0.6],
        GHOST_FLOOR,
        true,
      ),
    ];
    for (const dx of xs) {
      for (const sign of [-1, 1]) {
        out.push(
          box(
            "free-cell-dash",
            [center.x + dx, 0.025, center.z + (sign * spanZ) / 2],
            [DASH_LENGTH, 0.03, DASH_THICKNESS],
            DASH_COLOR,
            true,
          ),
        );
      }
    }
    for (const dz of zs) {
      for (const sign of [-1, 1]) {
        out.push(
          box(
            "free-cell-dash",
            [center.x + (sign * spanX) / 2, 0.025, center.z + dz],
            [DASH_THICKNESS, 0.03, DASH_LENGTH],
            DASH_COLOR,
            true,
          ),
        );
      }
    }
    return out;
  });
}
