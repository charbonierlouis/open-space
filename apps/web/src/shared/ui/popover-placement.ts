/** Point d'ancrage d'un panneau flottant : un bouton (`top` < `bottom`) ou un point de dépôt (égaux). */
export interface PopoverAnchor {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

const MARGIN = 8;
const GAP = 6;

/**
 * Position (fixe, en px) d'un panneau flottant près de son ancrage : sous celle-ci par défaut,
 * au-dessus seulement quand le bas manque de place et que le haut en a davantage ; toujours ramené
 * dans l'écran (marge de 8 px).
 */
export function placePopover({
  anchor,
  size,
  viewport,
}: {
  anchor: PopoverAnchor;
  size: { readonly width: number; readonly height: number };
  viewport: { readonly width: number; readonly height: number };
}): { left: number; top: number } {
  const spaceBelow = viewport.height - anchor.bottom - MARGIN;
  const spaceAbove = anchor.top - MARGIN;
  const above = spaceBelow < size.height + GAP && spaceAbove > spaceBelow;
  const wantedTop = above ? anchor.top - GAP - size.height : anchor.bottom + GAP;
  const maxTop = viewport.height - size.height - MARGIN;
  const maxLeft = viewport.width - size.width - MARGIN;
  return {
    left: Math.max(MARGIN, Math.min(anchor.left, maxLeft)),
    top: Math.max(MARGIN, Math.min(wantedTop, maxTop)),
  };
}
