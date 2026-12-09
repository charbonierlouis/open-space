import { DEFAULT_ROOM_AMBIANCE, type RoomAmbiance } from "./ambiance-furniture";
import {
  cellCenter,
  slotsFootprint,
  type CellSlot,
  type Footprint,
  CELL_DEPTH,
  CELL_WIDTH,
  WALL_HEIGHT,
} from "./building-grid";
import { DEFAULT_SEATS } from "./default-office";
import { clampWorkstationCount, computeOfficeLayout, type Workstation } from "./office-layout";
import type { RoomDimensions } from "./room";

export type { Footprint } from "./building-grid";

/** Agent assis à un poste : seul ce que la scène en affiche (identité et couleur du marqueur). */
export interface RoomOccupant {
  id: string;
  color: string;
  /** L'agent pilote un navigateur : un indicateur d'écran partagé est posé sur son poste. */
  sharingScreen?: boolean;
}

/**
 * Modèle d'entrée de la scène : un bureau à afficher. Défini ici (et non importé d'Organisation)
 * car les bounded contexts sont étanches ; la composition dans `src/app` traduit l'un en l'autre.
 * `slot` est la cellule de la pièce sur la grille de l'étage ; `occupants` est dans l'ordre de
 * recrutement : ils prennent les postes dans cet ordre.
 */
export interface OfficeRoomInput {
  id: string;
  name: string;
  seats: number;
  slot: CellSlot;
  ambiance: RoomAmbiance;
  occupants: readonly RoomOccupant[];
}

export interface PlacedWorkstation extends Workstation {
  occupant: RoomOccupant | null;
}

/** Pièce posée sur l'étage ; les postes sont en coordonnées de l'étage (plan XZ). */
export interface PlacedRoom {
  /** `null` pour le bureau par défaut (repli sans données) : non sélectionnable. */
  officeId: string | null;
  name: string;
  slot: CellSlot;
  ambiance: RoomAmbiance;
  /** Centre de la pièce, au sol. */
  center: { x: number; z: number };
  /** Toujours la taille de la cellule : toutes les pièces ont la même. */
  room: RoomDimensions;
  /** Nombre de postes affichés. */
  seats: number;
  /** Postes occupés (au plus `seats`). */
  occupied: number;
  workstations: PlacedWorkstation[];
}

/** Cellule libre proposée autour du bâtiment (« Nouvelle pièce ici »). */
export interface FreeCell {
  slot: CellSlot;
  center: { x: number; z: number };
}

export interface FloorPlan {
  rooms: PlacedRoom[];
  freeCells: FreeCell[];
  /** Emprise du bâtiment (cellules occupées et libres affichées), centrée sur l'origine. */
  footprint: Footprint;
}

const ROOM_DIMENSIONS: RoomDimensions = {
  width: CELL_WIDTH,
  depth: CELL_DEPTH,
  wallHeight: WALL_HEIGHT,
};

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

/**
 * Disposition de l'étage : chaque pièce à son emplacement (`cellCenter`, voir `building-grid`),
 * remplissant sa cellule ; les voisines sont donc collées. Les cellules libres (`freeSlots`) sont
 * placées sur la même grille. Le tout est translaté pour que l'emprise (pièces + cellules libres)
 * soit centrée sur l'origine (le soleil, la caméra et ses plans de clipping en dépendent). Sans
 * bureau : le bureau par défaut, sans cellule libre (ce n'est pas une vraie pièce).
 */
export function computeFloorPlan(
  inputs: readonly OfficeRoomInput[],
  freeSlots: readonly CellSlot[] = [],
): FloorPlan {
  const rooms: readonly RoomSource[] = inputs.length > 0 ? inputs : [DEFAULT_INPUT];
  const free = inputs.length > 0 ? freeSlots : [];

  const raw = slotsFootprint([...rooms.map((r) => r.slot), ...free])!;
  const shiftX = (raw.minX + raw.maxX) / 2;
  const shiftZ = (raw.minZ + raw.maxZ) / 2;
  const centerOf = (slot: CellSlot) => {
    const center = cellCenter(slot);
    return { x: center.x - shiftX, z: center.z - shiftZ };
  };

  return {
    rooms: rooms.map((input): PlacedRoom => {
      const center = centerOf(input.slot);
      const layout = computeOfficeLayout({ seats: input.seats });
      const workstations = layout.workstations.map((workstation, index) => ({
        ...workstation,
        id: `${input.id ?? "default"}:${workstation.id}`,
        position: {
          x: center.x + workstation.position.x,
          z: center.z + workstation.position.z,
        },
        occupant: input.occupants[index] ?? null,
      }));
      return {
        officeId: input.id,
        name: input.name,
        slot: input.slot,
        ambiance: input.ambiance,
        center,
        room: ROOM_DIMENSIONS,
        seats: clampWorkstationCount(input.seats),
        occupied: workstations.filter((w) => w.occupant !== null).length,
        workstations,
      };
    }),
    freeCells: free.map((slot) => ({ slot, center: centerOf(slot) })),
    footprint: {
      minX: raw.minX - shiftX,
      maxX: raw.maxX - shiftX,
      minZ: raw.minZ - shiftZ,
      maxZ: raw.maxZ - shiftZ,
    },
  };
}
