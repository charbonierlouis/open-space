/**
 * Ce que fait une touche sur un panneau flottant ouvert :
 *  - Échap ferme le panneau, où que soit le focus (la fenêtre en dessous reste ouverte) ;
 *  - Tab ferme un menu (pattern ARIA « menu » : le focus poursuit sa route) ; un panneau de choix
 *    (dialogue) laisse Tab circuler entre ses éléments.
 */
export function panelKeyDecision(input: {
  key: string;
  role: "dialog" | "menu";
}): "close" | "ignore" {
  if (input.key === "Escape") return "close";
  if (input.key === "Tab" && input.role === "menu") return "close";
  return "ignore";
}
