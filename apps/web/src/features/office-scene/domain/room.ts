/** Dimensions de la pièce, en unités de scène (1 unité ≈ 1 m). Centrée sur l'origine. */
export interface RoomDimensions {
  /** Étendue le long de l'axe X. */
  width: number;
  /** Étendue le long de l'axe Z. */
  depth: number;
  wallHeight: number;
}

/** Type de pièce : le bureau du CEO (#89, pièce d'honneur) ou un bureau standard. */
export type RoomKind = "standard" | "ceo";
