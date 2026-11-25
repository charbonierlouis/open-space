import { DEFAULT_SEATS } from "./default-office";
import { computeOfficeLayout, type Workstation } from "./office-layout";
import type { RoomDimensions } from "./room";

/** Écart entre deux pièces voisines de l'étage (unités de scène) : de quoi voir les murs de chacune. */
export const ROOM_GAP = 3;

/** Agent assis à un poste : seul ce que la scène en affiche (identité et couleur du marqueur). */
export interface RoomOccupant {
  id: string;
  color: string;
}

/**
 * Modèle d'entrée de la scène : un bureau à afficher. Défini ici (et non importé d'Organisation)
 * car les bounded contexts sont étanches ; la composition dans `src/app` traduit l'un en l'autre.
 * `occupants` est dans l'ordre de recrutement : ils prennent les postes dans cet ordre.
 */
export interface OfficeRoomInput {
  id: string;
  name: string;
  seats: number;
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
  /** Centre de la pièce, au sol. */
  center: { x: number; z: number };
  room: RoomDimensions;
  workstations: PlacedWorkstation[];
}

/** Emprise rectangulaire (plan XZ). */
export interface Footprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FloorPlan {
  rooms: PlacedRoom[];
  /** Emprise de l'étage entier, centrée sur l'origine. */
  footprint: Footprint;
}

const maxOf = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b), 0);

/**
 * Disposition de l'étage : les pièces en grille (≈ carrée, remplie ligne par ligne dans l'ordre
 * reçu), chaque pièce centrée dans sa cellule, colonnes et rangées séparées de `ROOM_GAP`. Le
 * tout est recentré sur l'origine. Sans bureau : le bureau par défaut (`DEFAULT_SEATS`).
 */
export function computeFloorPlan(inputs: readonly OfficeRoomInput[]): FloorPlan {
  const entries =
    inputs.length > 0
      ? inputs.map((input) => ({ input, layout: computeOfficeLayout({ seats: input.seats }) }))
      : [
          {
            input: { id: null, name: "", seats: DEFAULT_SEATS, occupants: [] },
            layout: computeOfficeLayout({ seats: DEFAULT_SEATS }),
          },
        ];

  const columns = Math.ceil(Math.sqrt(entries.length));
  const rowCount = Math.ceil(entries.length / columns);
  const columnWidths = Array.from({ length: columns }, (_, c) =>
    maxOf(entries.filter((_, i) => i % columns === c).map((e) => e.layout.room.width)),
  );
  const rowDepths = Array.from({ length: rowCount }, (_, r) =>
    maxOf(entries.filter((_, i) => Math.floor(i / columns) === r).map((e) => e.layout.room.depth)),
  );
  // Origine (bord min) de chaque colonne / rangée.
  const columnStarts: number[] = [];
  columnWidths.reduce((x, width, c) => ((columnStarts[c] = x), x + width + ROOM_GAP), 0);
  const rowStarts: number[] = [];
  rowDepths.reduce((z, depth, r) => ((rowStarts[r] = z), z + depth + ROOM_GAP), 0);

  const raw = entries.map(({ input, layout }, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      input,
      layout,
      x: columnStarts[column]! + columnWidths[column]! / 2,
      z: rowStarts[row]! + rowDepths[row]! / 2,
    };
  });

  const minX = Math.min(...raw.map((r) => r.x - r.layout.room.width / 2));
  const maxX = Math.max(...raw.map((r) => r.x + r.layout.room.width / 2));
  const minZ = Math.min(...raw.map((r) => r.z - r.layout.room.depth / 2));
  const maxZ = Math.max(...raw.map((r) => r.z + r.layout.room.depth / 2));
  const shiftX = (minX + maxX) / 2;
  const shiftZ = (minZ + maxZ) / 2;

  const rooms = raw.map(({ input, layout, x, z }): PlacedRoom => {
    const center = { x: x - shiftX, z: z - shiftZ };
    return {
      officeId: input.id,
      name: input.name,
      center,
      room: layout.room,
      workstations: layout.workstations.map((workstation, index) => ({
        ...workstation,
        id: `${input.id ?? "default"}:${workstation.id}`,
        position: {
          x: center.x + workstation.position.x,
          z: center.z + workstation.position.z,
        },
        occupant: input.occupants[index] ?? null,
      })),
    };
  });

  return {
    rooms,
    footprint: {
      minX: minX - shiftX,
      maxX: maxX - shiftX,
      minZ: minZ - shiftZ,
      maxZ: maxZ - shiftZ,
    },
  };
}
