import { CELL_DEPTH, CELL_WIDTH } from "./building-grid";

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

/** Marge (px) laissée entre deux étiquettes de pièces voisines. */
export const LABEL_MARGIN_PX = 8;
/** Marge (px) laissée autour du texte complet du bouton d'action dans la cellule. */
export const ACTION_LABEL_MARGIN_PX = 12;
/** Taille relative du bouton d'action « texte complet » (plus petit que les noms). */
export const ACTION_LABEL_SCALE = 0.8;
/** Diamètre (px, à l'écran) de la pastille « + » par défaut d'un emplacement libre. */
export const ACTION_COMPACT_DIAMETER_PX = 28;

// Estimation de la largeur dessinée d'une pastille (police `LABEL_SCREEN_HEIGHT_PX / 2`, graisse 600,
// marge de `0,45 × hauteur` de chaque côté) : le domaine ne mesure pas de texte, il décide avec cette
// estimation prudente (un peu large) pour que le texte réel tienne.
const CHAR_WIDTH_PX = 0.3 * LABEL_SCREEN_HEIGHT_PX;
const WIDE_CHAR_WIDTH_PX = 0.5 * LABEL_SCREEN_HEIGHT_PX;
const PADDING_PX = 0.9 * LABEL_SCREEN_HEIGHT_PX;
/** Premier point de code traité comme « large » (CJC, emoji…). */
const FIRST_WIDE_CODE_POINT = 0x1100;

/** Largeur estimée (px, à l'écran) d'une étiquette de `text`, marges comprises. */
export function estimateLabelWidthPx(text: string): number {
  let width = PADDING_PX;
  for (const char of text) {
    width += char.codePointAt(0)! >= FIRST_WIDE_CODE_POINT ? WIDE_CHAR_WIDTH_PX : CHAR_WIDTH_PX;
  }
  return width;
}

/**
 * Largeur (px) de la cellule à l'écran : écart horizontal entre les étiquettes de deux cellules
 * voisines (le plus étroit des deux axes, vue isométrique : un côté de longueur L s'étale sur
 * `L / √2` pixels par unité de zoom). Deux étiquettes dont la largeur tient dans cet écart ne se
 * recouvrent jamais.
 */
export function projectedCellWidthPx(zoom: number): number {
  return (Math.min(CELL_WIDTH, CELL_DEPTH) / Math.SQRT2) * Math.max(zoom, 0);
}

/** Nombre minimal de caractères d'un nom court (ellipse comprise) : en dessous, l'étiquette est masquée. */
const MIN_SHORT_CHARS = 4;

/**
 * Texte de l'étiquette d'une pièce selon la place à l'écran : « Nom · n/m » si elle tient dans la
 * cellule projetée, sinon le nom seul, tronqué avec « … » à la place disponible, sinon `null`
 * (masquée : même un nom court de `MIN_SHORT_CHARS` caractères ne tient pas). La pièce ciblée garde
 * toujours son étiquette complète. Les noms restent lisibles dans la fenêtre Bureaux.
 */
export function roomLabelDisplay(input: {
  name: string;
  occupied: number;
  seats: number;
  focused: boolean;
  zoom: number;
  /** Faux (bureau du CEO, un seul poste) : le nom seul, sans « n/m ». Vrai par défaut. */
  showSeats?: boolean;
  /** Largeur de la pièce relativement à une cellule standard (1,5 pour le bureau du CEO) : plus de place. */
  widthScale?: number;
}): string | null {
  const { name, occupied, seats, focused, zoom, showSeats = true, widthScale = 1 } = input;
  const full = showSeats ? roomTitle(name, occupied, seats) : roomLabelText(name);
  if (focused) return full;
  const available = projectedCellWidthPx(zoom) * widthScale - LABEL_MARGIN_PX;
  if (estimateLabelWidthPx(full) <= available) return full;
  const short = roomLabelText(name);
  if (estimateLabelWidthPx(short) <= available) return short;
  const chars = [...(short.endsWith("…") ? short.slice(0, -1) : short)];
  for (let count = chars.length; count >= MIN_SHORT_CHARS - 1; count--) {
    const truncated = `${chars.slice(0, count).join("")}…`;
    if (estimateLabelWidthPx(truncated) <= available) return truncated;
  }
  return null;
}

/** Le texte complet du bouton d'action tient dans la cellule projetée (avec sa marge). */
export function actionLabelFits(zoom: number, labelWidthPx: number): boolean {
  return projectedCellWidthPx(zoom) >= labelWidthPx + ACTION_LABEL_MARGIN_PX;
}

/**
 * Apparence du bouton d'un emplacement libre : pastille ronde « + » par défaut (elle ne couvre pas le
 * bâtiment en vue d'ensemble), texte complet au survol de la cellule ou quand il tient. Le bouton
 * est toujours affiché, donc toujours cliquable : jamais de bouton masqué qui capte les clics.
 */
export function actionLabelMode(input: {
  zoom: number;
  hovered: boolean;
  labelWidthPx: number;
}): "compact" | "full" {
  return input.hovered || actionLabelFits(input.zoom, input.labelWidthPx) ? "full" : "compact";
}

/** Pas relatif entre deux seuils de zoom (≈ 4 %) : les étiquettes ne se recomposent qu'à un seuil. */
const ZOOM_BUCKET_RATIO = 1.04;

/** Seuil de zoom (entier, échelle logarithmique) : l'état React ne change qu'en le franchissant. */
export function zoomBucket(zoom: number): number {
  return Math.round(Math.log(Math.max(zoom, 1e-3)) / Math.log(ZOOM_BUCKET_RATIO));
}

/** Zoom représentatif d'un seuil. */
export function zoomOfBucket(bucket: number): number {
  return ZOOM_BUCKET_RATIO ** bucket;
}
