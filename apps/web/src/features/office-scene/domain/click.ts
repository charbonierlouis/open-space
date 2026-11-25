/**
 * Déplacement maximal du pointeur (pixels) entre l'appui et le relâchement pour compter comme un
 * clic. R3F appelle `onClick` même après un glissement : il faut filtrer sur `event.delta`.
 */
export const CLICK_MAX_DELTA_PX = 2;

/** Vrai si `delta` (distance parcourue par le pointeur depuis l'appui) est celle d'un clic, pas d'un glissement. */
export function isClickWithoutDrag(deltaPx: number): boolean {
  return deltaPx <= CLICK_MAX_DELTA_PX;
}
