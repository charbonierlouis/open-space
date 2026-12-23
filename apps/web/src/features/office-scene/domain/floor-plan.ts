import {
  DEFAULT_ROOM_AMBIANCE,
  workstationFootprint,
  type RoomAmbiance,
} from "./ambiance-furniture";
import { BREAK_ROOM_NAME } from "./break-room";
import { layoutCells, type CellSlot, type Footprint, WALL_HEIGHT } from "./building-grid";
import { computeBuildingWalls } from "./building-walls";
import { CEO_DESK, roomFurnitureOf } from "./ceo-office";
import { findCoffeeCorner, type CoffeeCorner } from "./coffee-corner";
import { DEFAULT_SEATS } from "./default-office";
import {
  clampWorkstationCount,
  computeOfficeLayout,
  DESK_ROTATION,
  type Workstation,
} from "./office-layout";
import type { RoomDimensions, RoomKind } from "./room";

export type { Footprint } from "./building-grid";
export type { RoomKind } from "./room";

/** Agent assis à un poste : seul ce que la scène en affiche (identité et couleur du marqueur). */
export interface RoomOccupant {
  id: string;
  /** Prénom affiché sur sa pastille. */
  name?: string;
  color: string;
  /** L'agent pilote un navigateur : un indicateur d'écran partagé est posé sur son poste. */
  sharingScreen?: boolean;
  /** L'agent CEO (#89) : tenue distinctive, animé à part (lit, puis confie). */
  ceo?: true;
}

/**
 * Modèle d'entrée de la scène : un bureau à afficher. Défini ici (et non importé d'Organisation)
 * car les bounded contexts sont étanches ; la composition dans `src/app` traduit l'un en l'autre.
 * `slot` est la cellule de la pièce sur la grille de l'étage ; `occupants` est dans l'ordre de
 * recrutement : ils prennent les postes dans cet ordre.
 */
export interface OfficeRoomInput {
  id: string;
  /** `ceo` : la pièce d'honneur (#89), plus grande, à l'ambiance fixe. Absent : un bureau standard. */
  kind?: RoomKind;
  name: string;
  seats: number;
  slot: CellSlot;
  ambiance: RoomAmbiance;
  occupants: readonly RoomOccupant[];
}

export interface PlacedWorkstation extends Workstation {
  occupant: RoomOccupant | null;
  /** `ceo` : le bureau design du CEO (#89), plus large qu'un poste standard. */
  design?: "ceo";
}

/** Pièce posée sur l'étage ; les postes sont en coordonnées de l'étage (plan XZ). */
export interface PlacedRoom {
  /** `null` pour le bureau par défaut (repli sans données) et la salle de pause : non sélectionnable. */
  officeId: string | null;
  kind: RoomKind;
  name: string;
  slot: CellSlot;
  ambiance: RoomAmbiance;
  /** Murs du fond (nord, ouest) qui existent : sans voisine de ce côté (sinon, une cloison basse). */
  backWalls: { north: boolean; west: boolean };
  /** Centre de la pièce, au sol. */
  center: { x: number; z: number };
  /**
   * La taille de la cellule : celle d'un bureau standard, sauf pour le bureau du CEO (1,5 fois plus
   * grand) et les pièces de sa rangée ou de sa colonne, élargies pour rester jointives.
   */
  room: RoomDimensions;
  /** Nombre de postes affichés (un seul, le bureau design, pour le bureau du CEO). */
  seats: number;
  /** Postes occupés (au plus `seats`). */
  occupied: number;
  workstations: PlacedWorkstation[];
  /** Coin café (#344), relatif au centre ; `null` : bureau du CEO, ou aucune place libre. */
  coffeeCorner: CoffeeCorner | null;
}

/** Cellule libre proposée autour du bâtiment (« Nouvelle pièce ici »). */
export interface FreeCell {
  slot: CellSlot;
  center: { x: number; z: number };
  /** Taille de la cellule (élargie dans la rangée ou la colonne du bureau du CEO). */
  room: RoomDimensions;
}

export interface FloorPlan {
  rooms: PlacedRoom[];
  freeCells: FreeCell[];
  /** Emprise du bâtiment (cellules occupées et libres affichées), centrée sur l'origine. */
  footprint: Footprint;
}

/** Bureau à placer : un bureau stocké, ou le bureau par défaut (sans identifiant). */
type RoomSource = Omit<OfficeRoomInput, "id"> & { id: string | null };

const DEFAULT_INPUT: RoomSource = {
  id: null,
  name: "",
  seats: DEFAULT_SEATS,
  slot: { x: 0, y: 0 },
  ambiance: DEFAULT_ROOM_AMBIANCE,
  occupants: [],
};

const breakRoomSource = (slot: CellSlot): RoomSource => ({
  id: null,
  kind: "break",
  name: BREAK_ROOM_NAME,
  seats: 0,
  slot,
  ambiance: DEFAULT_ROOM_AMBIANCE,
  occupants: [],
});

/**
 * Disposition de l'étage : chaque pièce à son emplacement (`layoutCells`, voir `building-grid`),
 * remplissant sa cellule ; les voisines sont donc collées. Le bureau du CEO (#89) est 1,5 fois plus
 * grand : sa colonne et sa rangée sont élargies, sans chevauchement. Les cellules libres (`freeSlots`) sont
 * placées sur la même grille. Le tout est translaté pour que l'emprise (pièces + cellules libres)
 * soit centrée sur l'origine (le soleil, la caméra et ses plans de clipping en dépendent). Sans
 * bureau : le bureau par défaut, sans cellule libre (ce n'est pas une vraie pièce) ni salle de pause.
 * `breakRoom` (#250) : la salle de pause, une cellule standard sans poste ni occupant.
 */
export function computeFloorPlan(
  inputs: readonly OfficeRoomInput[],
  freeSlots: readonly CellSlot[] = [],
  breakRoom: { readonly slot: CellSlot } | null = null,
): FloorPlan {
  const rooms: readonly RoomSource[] =
    inputs.length === 0
      ? [DEFAULT_INPUT]
      : breakRoom === null
        ? inputs
        : [...inputs, breakRoomSource(breakRoom.slot)];
  const free = inputs.length > 0 ? freeSlots : [];

  const rects = layoutCells([
    ...rooms.map((r) => ({ slot: r.slot, wide: r.kind === "ceo" })),
    ...free.map((slot) => ({ slot })),
  ]);
  const raw: Footprint = {
    minX: Math.min(...rects.map((r) => r.center.x - r.width / 2)),
    maxX: Math.max(...rects.map((r) => r.center.x + r.width / 2)),
    minZ: Math.min(...rects.map((r) => r.center.z - r.depth / 2)),
    maxZ: Math.max(...rects.map((r) => r.center.z + r.depth / 2)),
  };
  const shiftX = (raw.minX + raw.maxX) / 2;
  const shiftZ = (raw.minZ + raw.maxZ) / 2;
  const placed = rects.map((rect) => ({
    center: { x: rect.center.x - shiftX, z: rect.center.z - shiftZ },
    room: {
      width: rect.width,
      depth: rect.depth,
      wallHeight: WALL_HEIGHT,
    } satisfies RoomDimensions,
  }));

  const walls = computeBuildingWalls(rooms.map((r) => r.slot));
  const hasBackWall = (slot: CellSlot, side: "north" | "west") =>
    walls.backWalls.some((w) => w.side === side && w.slot.x === slot.x && w.slot.y === slot.y);

  return {
    rooms: rooms.map((input, index): PlacedRoom => {
      const { center, room } = placed[index]!;
      const kind: RoomKind = input.kind ?? "standard";
      const layout = computeOfficeLayout({ seats: input.seats });
      // Le bureau du CEO n'a qu'un poste : son bureau design, occupé par le CEO.
      const stations: (Workstation & { design?: "ceo" })[] =
        kind === "ceo"
          ? [{ id: "ceo-desk", position: { ...CEO_DESK }, rotationY: DESK_ROTATION, design: "ceo" }]
          : kind === "break"
            ? []
            : layout.workstations;
      const workstations = stations.map((workstation, slotIndex) => ({
        ...workstation,
        id: `${input.id ?? "default"}:${workstation.id}`,
        position: {
          x: center.x + workstation.position.x,
          z: center.z + workstation.position.z,
        },
        occupant: input.occupants[slotIndex] ?? null,
      }));
      const backWalls = {
        north: hasBackWall(input.slot, "north"),
        west: hasBackWall(input.slot, "west"),
      };
      return {
        officeId: input.id,
        kind,
        name: input.name,
        slot: input.slot,
        ambiance: input.ambiance,
        backWalls,
        center,
        room,
        seats: kind === "ceo" ? 1 : kind === "break" ? 0 : clampWorkstationCount(input.seats),
        occupied: workstations.filter((w) => w.occupant !== null).length,
        workstations,
        coffeeCorner:
          kind === "ceo"
            ? null
            : findCoffeeCorner({
                dimensions: room,
                furniture: roomFurnitureOf({ kind, ambiance: input.ambiance, room, backWalls }),
                stations: stations.map(workstationFootprint),
              }),
      };
    }),
    freeCells: free.map((slot, index) => ({
      slot,
      center: placed[rooms.length + index]!.center,
      room: placed[rooms.length + index]!.room,
    })),
    footprint: {
      minX: raw.minX - shiftX,
      maxX: raw.maxX - shiftX,
      minZ: raw.minZ - shiftZ,
      maxZ: raw.maxZ - shiftZ,
    },
  };
}
