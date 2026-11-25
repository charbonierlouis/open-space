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
