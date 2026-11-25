/**
 * État d'ouverture des fenêtres de la coque : état d'UI pur, sans React ni navigateur.
 * Une seule fenêtre est ouverte à la fois (`null` : aucune).
 */
export const PANEL_IDS = ["shop", "offices", "connection", "settings"] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export type OpenPanel = PanelId | null;

export type PanelAction =
  { type: "open"; panel: PanelId } | { type: "close" } | { type: "toggle"; panel: PanelId };

export function panelReducer(current: OpenPanel, action: PanelAction): OpenPanel {
  switch (action.type) {
    case "open":
      return action.panel;
    case "close":
      return null;
    case "toggle":
      return current === action.panel ? null : action.panel;
  }
}

/** Titre et sous-titre de l'en-tête de chaque fenêtre. */
export const PANEL_VIEWS: Record<PanelId, { title: string; subtitle: string }> = {
  shop: { title: "Boutique", subtitle: "Recrutez de nouveaux agents" },
  offices: { title: "Bureaux", subtitle: "Organisez vos espaces de travail" },
  connection: { title: "Connexion", subtitle: "Reliez Open Space à votre ordinateur" },
  settings: { title: "Réglages", subtitle: "Personnalisez Open Space" },
};
