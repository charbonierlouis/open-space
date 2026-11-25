/** Un appui qui suit l'ouverture de moins de ce délai (ms) ne peut pas fermer la fenêtre. */
export const BACKDROP_GRACE_MS = 300;

/**
 * Faut-il fermer la fenêtre après un clic sur son fond ? Seulement si l'appui (pointerdown) ET le
 * clic ont eu lieu sur le fond : un glissement parti du contenu (sélection de texte, champ) qui
 * finit sur le fond ne ferme rien. Un appui juste après l'ouverture est ignoré : c'est le 2e clic
 * d'un double clic sur le bouton qui a ouvert la fenêtre, tombé sur le fond qui vient d'apparaître.
 * `pressedAt` / `openedAt` sont des horodatages en ms de la même horloge ; `pressedAt` vaut `null`
 * quand aucun appui n'a été vu par la fenêtre.
 */
export function shouldCloseOnBackdrop(input: {
  pressedOnBackdrop: boolean;
  pressedAt: number | null;
  clickedOnBackdrop: boolean;
  openedAt: number;
}): boolean {
  const { pressedOnBackdrop, pressedAt, clickedOnBackdrop, openedAt } = input;
  if (!pressedOnBackdrop || !clickedOnBackdrop || pressedAt === null) return false;
  return pressedAt - openedAt >= BACKDROP_GRACE_MS;
}
