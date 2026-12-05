/**
 * Touche pressée dans la liste des livrables → index à viser, `null` si la touche n'est pas prise.
 * Flèches haut/bas d'un cran (sans boucler), Début et Fin aux extrémités ; Tab reste au navigateur.
 */
export function listKeyTarget(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return Math.min(count - 1, index + 1);
    case "ArrowUp":
      return Math.max(0, index - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
