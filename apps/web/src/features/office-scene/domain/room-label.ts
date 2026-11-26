/** Longueur maximale (en caractères) du nom affiché sur une pièce, ellipse comprise. */
export const MAX_LABEL_LENGTH = 28;

/** Texte de l'étiquette d'une pièce : nom épuré, coupé par caractères entiers (pas d'emoji tronqué). */
export function roomLabelText(name: string): string {
  const chars = [...name.trim()];
  if (chars.length <= MAX_LABEL_LENGTH) return chars.join("");
  return `${chars.slice(0, MAX_LABEL_LENGTH - 1).join("")}…`;
}

/** Hauteur de l'étiquette à l'écran, en pixels : lisible en vue d'ensemble comme en vue bureau. */
export const LABEL_SCREEN_HEIGHT_PX = 28;
/** Écart entre le haut du mur et le bas de l'étiquette (unités de scène). */
const LABEL_CLEARANCE = 0.3;

/**
 * Hauteur de l'étiquette dans la scène pour qu'elle garde `LABEL_SCREEN_HEIGHT_PX` à l'écran :
 * avec une caméra orthographique, la taille d'un sprite suit le zoom (pixels par unité de scène).
 */
export function roomLabelHeight(zoom: number): number {
  return LABEL_SCREEN_HEIGHT_PX / Math.max(zoom, 1e-3);
}

/** Hauteur (au-dessus du sol) du bas de l'étiquette : toujours au-dessus des murs. */
export function roomLabelElevation(wallHeight: number): number {
  return wallHeight + LABEL_CLEARANCE;
}

/** Titre d'une pièce : « Nom · n/m » (nom coupé, jamais le décompte des postes occupés). */
export function roomTitle(name: string, occupied: number, seats: number): string {
  return `${roomLabelText(name)} · ${occupied}/${seats}`;
}

/** Zoom (pixels par unité de scène) sous lequel les boutons des emplacements libres sont masqués. */
export const ACTION_LABEL_MIN_ZOOM = 6;

/**
 * Le bouton « Nouvelle pièce ici » garde une taille constante à l'écran : sur un petit écran, en vue
 * d'ensemble d'un grand étage, ils recouvriraient tout le bâtiment. Sous ce zoom ils sont masqués
 * (la cellule en pointillés reste cliquable) ; un zoom les fait réapparaître.
 */
export function actionLabelVisible(zoom: number): boolean {
  return zoom >= ACTION_LABEL_MIN_ZOOM;
}
