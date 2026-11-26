/**
 * Côté d'ouverture du menu d'une carte : vers le bas par défaut (la première rangée n'est pas coupée
 * par le haut de la fenêtre), vers le haut seulement quand le bas manque de place et que le haut en
 * a davantage.
 */
export function menuPlacement({
  spaceAbove,
  spaceBelow,
  menuHeight,
}: {
  spaceAbove: number;
  spaceBelow: number;
  menuHeight: number;
}): "above" | "below" {
  return spaceBelow < menuHeight && spaceAbove > spaceBelow ? "above" : "below";
}
