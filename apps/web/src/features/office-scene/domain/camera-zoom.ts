import { clampToRange } from "./camera-bounds";

/** Facteur appliqué au zoom par un appui sur « + » ou « − ». */
export const ZOOM_STEP_FACTOR = 1.25;

/** Zoom après un pas, borné par la plage du cadrage courant (jamais de zoom hors des limites). */
export function stepZoom(
  current: number,
  direction: "in" | "out",
  range: { min: number; max: number },
): number {
  const next = direction === "in" ? current * ZOOM_STEP_FACTOR : current / ZOOM_STEP_FACTOR;
  return clampToRange(next, range.min, range.max);
}

/**
 * Zoom d'où part une commande de zoom. Pendant une transition de cadrage, la commande la termine
 * d'abord (sinon la transition écraserait le zoom à l'image suivante) : on part donc du zoom
 * d'arrivée.
 */
export function zoomBase(input: { animating: boolean; current: number; goal: number }): number {
  return input.animating ? input.goal : input.current;
}
