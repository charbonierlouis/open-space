/** Dimensions de la pièce, en unités de scène (1 unité ≈ 1 m). Centrée sur l'origine. */
export interface RoomDimensions {
  /** Étendue le long de l'axe X. */
  width: number;
  /** Étendue le long de l'axe Z. */
  depth: number;
  wallHeight: number;
}
