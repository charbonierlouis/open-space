import { MAX_SEATS, MIN_SEATS } from "../domain/office";
import type { Ambiance } from "../domain/ambiance";

/** Taille d'une pièce : le nombre de postes et son nom dans la fenêtre « Construire une pièce ». */
export interface OfficeSize {
  readonly seats: number;
  readonly label: string;
}

export const OFFICE_SIZES: readonly OfficeSize[] = [
  { seats: MIN_SEATS, label: "Petit" },
  { seats: MIN_SEATS + 1, label: "Moyen" },
  { seats: MIN_SEATS + 2, label: "Grand" },
  { seats: MAX_SEATS, label: "Open space" },
];

/** Vignette d'une ambiance : libellé et couleurs du sol et du mur (celles de la scène 3D). */
export interface AmbianceOption {
  readonly id: Ambiance;
  readonly label: string;
  readonly floor: string;
  readonly wall: string;
}

/**
 * Les contextes ne s'importent pas : ces couleurs reprennent `AMBIANCE_STYLES` de la scène, et un test
 * de composition (`src/app/ambiance-colors.test.ts`) garantit qu'elles restent identiques.
 */
export const AMBIANCE_OPTIONS: readonly AmbianceOption[] = [
  { id: "light_wood", label: "Parquet clair", floor: "#d9b27c", wall: "#bcd9ee" },
  { id: "gaming", label: "Salle gaming", floor: "#2c2548", wall: "#3b3560" },
  { id: "garden", label: "Jardin", floor: "#e9f2df", wall: "#d4ecc9" },
  { id: "carpet", label: "Moquette", floor: "#a9bad3", wall: "#f4ecd8" },
];

/** Libellé français d'une ambiance. */
export function ambianceLabel(id: Ambiance): string {
  return AMBIANCE_OPTIONS.find((option) => option.id === id)?.label ?? id;
}

/** Couleur du sol d'une ambiance (vignettes et aperçus). */
export function ambianceFloor(id: Ambiance): string {
  return AMBIANCE_OPTIONS.find((option) => option.id === id)?.floor ?? AMBIANCE_OPTIONS[0]!.floor;
}
