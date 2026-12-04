/** Onglets du panneau d'un agent : « En direct » à l'ouverture, « Livrables » (#124), « Fiche » pour ses réglages. */
export type PanelTab = "live" | "deliverables" | "sheet";

export const INITIAL_PANEL_TAB: PanelTab = "live";

/**
 * Une fermeture retenue par la garde affiche son avertissement dans la « Fiche » : on y bascule
 * à chaque nouvelle tentative.
 */
export function tabAfterCloseAttempt(tab: PanelTab, seen: number, attempt: number): PanelTab {
  return attempt !== seen ? "sheet" : tab;
}

/** Focus initial du panneau : le bouton retour, hors des onglets donc visible quel que soit l'onglet. */
export function panelFocusTarget(): "back" {
  return "back";
}
