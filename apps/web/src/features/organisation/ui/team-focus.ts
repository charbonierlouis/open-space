import type { Id } from "@open-space/shared/domain";

/**
 * Éléments du tiroir « Mon équipe » à qui rendre le focus quand l'écran change. Chaque écran enregistre
 * les siens (`null` au démontage) ; `TeamPanel` décide qui reçoit le focus.
 */
export interface TeamFocusRegistry {
  listHeading(element: HTMLElement | null): void;
  /** La ligne d'un agent : le focus y revient quand on referme sa fiche. */
  row(agentId: Id, element: HTMLElement | null): void;
  sheetHeading(element: HTMLElement | null): void;
  /** Le bouton « Mon équipe » (retour à la liste) : premier élément de la fiche dans l'ordre de tabulation, il reçoit le focus à son ouverture. */
  sheetBack(element: HTMLElement | null): void;
  /** Le bouton « Renvoyer X » de la fiche : le focus y revient si on renonce au renvoi. */
  dismissButton(element: HTMLElement | null): void;
  /** « Garder X » : le choix sûr, qui reçoit le focus à l'ouverture de la confirmation. */
  keepButton(element: HTMLElement | null): void;
}
