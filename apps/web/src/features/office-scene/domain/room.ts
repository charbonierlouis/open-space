/** Dimensions de la pièce, en unités de scène (1 unité ≈ 1 m). Centrée sur l'origine. */
export interface RoomDimensions {
  /** Étendue le long de l'axe X. */
  width: number;
  /** Étendue le long de l'axe Z. */
  depth: number;
  wallHeight: number;
}

/** Type de pièce : bureau standard, bureau du CEO (#89, pièce d'honneur) ou salle de pause (#250). */
export type RoomKind = "standard" | "ceo" | "break";
