import { MAX_OFFICE_SEATS, MIN_OFFICE_SEATS, type Office } from "@open-space/shared/domain";
import type { RoomDimensions } from "./room";

/** Postes affichés : exactement les places d'un bureau (bornes du domaine Organisation). */
export const MIN_WORKSTATIONS = MIN_OFFICE_SEATS;
export const MAX_WORKSTATIONS = MAX_OFFICE_SEATS;

/** Écart entre deux postes d'une même rangée (axe X) et entre deux rangées (axe Z). */
const SPACING_X = 3.2;
const SPACING_Z = 3.6;
/** Distance minimale entre un poste et un mur. */
const MARGIN = 2.2;
const WALL_HEIGHT = 3;

/**
 * Cap des postes : l'agent fait face à +X (son avant est -Z local), donc au trois quarts face à la
 * caméra, écran sur sa gauche : la composition de la maquette (#390).
 */
export const DESK_ROTATION = -Math.PI / 2;

export interface Workstation {
  id: string;
  /** Position du centre du bureau, au sol (plan XZ). */
  position: { x: number; z: number };
  /** Rotation autour de Y, en radians ; 0 = poste tourné vers le mur du fond (-Z). */
  rotationY: number;
}

export interface OfficeLayout {
  workstations: Workstation[];
  room: RoomDimensions;
}

/**
 * Nombre de postes affiché pour une capacité de bureau donnée. Hors bornes on **borne** plutôt que
 * de lever une erreur : la config vient d'ailleurs (base de données, saisie) et la scène doit
 * toujours pouvoir s'afficher. Les valeurs non entières sont arrondies à l'inférieur, les valeurs
 * non numériques (NaN) retombent sur le minimum.
 */
export function clampWorkstationCount(seats: number): number {
  if (Number.isNaN(seats)) return MIN_WORKSTATIONS;
  const whole = Math.floor(seats);
  return Math.min(MAX_WORKSTATIONS, Math.max(MIN_WORKSTATIONS, whole));
}

/**
 * Disposition du bureau : postes en grille (1 rangée jusqu'à 3 postes, 2 rangées au-delà), chaque
 * rangée centrée sur l'origine, tous au même cap (`DESK_ROTATION`) ; pièce dérivée de la grille.
 */
export function computeOfficeLayout(office: Pick<Office, "seats">): OfficeLayout {
  const count = clampWorkstationCount(office.seats);
  const rows = count <= 3 ? 1 : 2;
  const columns = Math.ceil(count / rows);

  const workstations: Workstation[] = [];
  for (let index = 0; index < count; index += 1) {
    const row = Math.floor(index / columns);
    const inRow = Math.min(columns, count - row * columns);
    const column = index - row * columns;
    workstations.push({
      id: `workstation-${index + 1}`,
      position: {
        x: (column - (inRow - 1) / 2) * SPACING_X,
        z: (row - (rows - 1) / 2) * SPACING_Z,
      },
      rotationY: DESK_ROTATION,
    });
  }

  const room: RoomDimensions = {
    width: columns * SPACING_X + 2 * MARGIN,
    depth: rows * SPACING_Z + 2 * MARGIN,
    wallHeight: WALL_HEIGHT,
  };
  return { workstations, room };
}
