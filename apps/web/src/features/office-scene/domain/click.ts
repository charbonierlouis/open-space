/**
 * Déplacement maximal du pointeur (pixels) entre l'appui et le relâchement pour compter comme un
 * clic. R3F appelle `onClick` même après un glissement : il faut filtrer sur `event.delta`.
 */
export const CLICK_MAX_DELTA_PX = 2;

/** Vrai si `delta` (distance parcourue par le pointeur depuis l'appui) est celle d'un clic, pas d'un glissement. */
export function isClickWithoutDrag(deltaPx: number): boolean {
  return deltaPx <= CLICK_MAX_DELTA_PX;
}

/** Objet touché par le rayon : seuls ses données et sa chaîne de parents comptent ici. */
interface PickedObject {
  readonly userData?: Readonly<Record<string, unknown>>;
  readonly parent?: unknown;
}

/**
 * Vrai si l'un des objets sous le pointeur (ou l'un de ses parents) porte `userData.clickPriority`.
 * Une zone cliquable large (le volume d'une pièce) laisse alors passer le clic : un petit élément
 * posé à l'intérieur (l'indicateur d'écran partagé) serait sinon toujours touché après elle.
 */
export function hasPriorityTarget(intersections: readonly { readonly object: unknown }[]): boolean {
  return intersections.some(({ object }) => {
    let current = object as PickedObject | null | undefined;
    while (current) {
      if (current.userData?.clickPriority === true) return true;
      current = current.parent as PickedObject | null | undefined;
    }
    return false;
  });
}
