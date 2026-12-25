import { MAX_SEATS, MIN_SEATS } from "../domain/office";
import type { Ambiance } from "../domain/ambiance";

/** Taille d'une pièce : le nombre de postes et son nom dans la fenêtre « Construire une pièce ». */
export interface OfficeSize {
  readonly seats: number;
  readonly label: string;
}

/** Noms des tailles, du plus petit au plus grand (un par nombre de postes de MIN à MAX). */
const SIZE_LABELS = ["Petit", "Moyen", "Grand", "Open space"] as const;

/** Une taille par nombre de postes, de `MIN_SEATS` à `MAX_SEATS` : la plage vient du domaine. */
export const OFFICE_SIZES: readonly OfficeSize[] = Array.from(
  { length: MAX_SEATS - MIN_SEATS + 1 },
  (_, index) => ({
    seats: MIN_SEATS + index,
    label: SIZE_LABELS[index] ?? `${MIN_SEATS + index} postes`,
  }),
);

/** Vignette d'une ambiance : libellé et couleurs du sol et du mur (celles de la scène 3D). */
export interface AmbianceOption {
  readonly id: Ambiance;
  readonly label: string;
  readonly floor: string;
  readonly wall: string;
  /** Repère court sous le nom (« Défaut », métier évoqué) ; absent : aucun. */
  readonly hint?: string;
}

/**
 * Les contextes ne s'importent pas : ces couleurs reprennent `AMBIANCE_STYLES` de la scène, et un test
 * de composition (`src/app/ambiance-colors.test.ts`) garantit qu'elles restent identiques.
 */
export const AMBIANCE_OPTIONS: readonly AmbianceOption[] = [
  {
    id: "light_wood",
    label: "Parquet clair",
    floor: "#d9b47d",
    wall: "#bed2df",
    hint: "Défaut",
  },
  { id: "gaming", label: "Salle gaming", floor: "#34304a", wall: "#4f466b" },
  { id: "garden", label: "Jardin", floor: "#e6e9d6", wall: "#c3d6b2" },
  { id: "carpet", label: "Moquette", floor: "#a3b3cc", wall: "#ecdfc0" },
];

/** Libellé français d'une ambiance. */
export function ambianceLabel(id: Ambiance): string {
  return AMBIANCE_OPTIONS.find((option) => option.id === id)?.label ?? id;
}

/** Couleur du sol d'une ambiance (vignettes et aperçus). */
export function ambianceFloor(id: Ambiance): string {
  return AMBIANCE_OPTIONS.find((option) => option.id === id)?.floor ?? AMBIANCE_OPTIONS[0]!.floor;
}
