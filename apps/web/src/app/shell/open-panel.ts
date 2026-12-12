/**
 * État d'ouverture des fenêtres et du tiroir de la coque : état d'UI pur, sans React ni navigateur.
 * Une seule fenêtre ou un seul tiroir est ouvert à la fois (`null` : aucun).
 */
import type { DrawerMode } from "@/shared/ui/drawer-layout";

export const PANEL_IDS = [
  "shop",
  "offices",
  "build",
  "connection",
  "settings",
  "tasks",
  "workflows",
  "routines",
  "tools",
  "deliverables",
  "day",
] as const;
export type PanelId = (typeof PANEL_IDS)[number];
/** Le tiroir « Mon équipe » : un panneau à droite, qui laisse la scène visible et utilisable. */
export type DrawerId = "team";
export type OpenPanel = PanelId | DrawerId | null;

/** Identifiant du tiroir dans la page : cible de `aria-controls` des boutons qui l'ouvrent. */
export const TEAM_DRAWER_ID = "team-drawer";

export const isDrawer = (panel: OpenPanel): panel is DrawerId => panel === "team";

/**
 * Les demandes d'autorisation (notification, pastille, fenêtre) sont inertes derrière toute fenêtre
 * modale : une fenêtre, ou le tiroir « Équipe » affiché en feuille modale (le tiroir latéral laisse
 * la page utilisable).
 */
export const permissionsBlocked = (panel: OpenPanel, mode: DrawerMode): boolean =>
  panel !== null && !(isDrawer(panel) && mode === "side");

export type PanelAction =
  | { type: "open"; panel: PanelId | DrawerId }
  /** Bouton à `aria-expanded` : un second clic referme ce qu'il a ouvert. */
  | { type: "toggle"; panel: PanelId | DrawerId }
  | { type: "close" };

export function panelReducer(current: OpenPanel, action: PanelAction): OpenPanel {
  switch (action.type) {
    case "open":
      return action.panel;
    case "toggle":
      return current === action.panel ? null : action.panel;
    case "close":
      return null;
  }
}

/**
 * Garde des modifications non enregistrées de la fiche d'un agent : toute action qui ferait quitter le
 * tiroir (fermer, second clic sur « Équipe », ouvrir une autre fenêtre) est retenue (`warn`) tant que la
 * fiche a des modifications en attente ; sinon elle s'applique (`apply`).
 */
export function guardPanelAction(
  current: OpenPanel,
  action: PanelAction,
  hasPendingChanges: boolean,
): "apply" | "warn" {
  const leavesDrawer = isDrawer(current) && panelReducer(current, action) !== current;
  return hasPendingChanges && leavesDrawer ? "warn" : "apply";
}

/** Titre, sous-titre et largeur de l'en-tête de chaque fenêtre (`wide` : plans et grilles de cartes). */
export const PANEL_VIEWS: Record<PanelId, { title: string; subtitle: string; wide: boolean }> = {
  shop: {
    title: "Boutique d'agents",
    subtitle: "Embauchez des coéquipiers prêts à travailler sur vos projets.",
    wide: true,
  },
  offices: {
    title: "Mes bureaux",
    subtitle: "Un bureau = une équipe qui travaille sur un projet de votre ordinateur.",
    wide: true,
  },
  build: {
    title: "Construire une pièce",
    subtitle: "Choisissez la taille, l'ambiance et l'emplacement de la nouvelle pièce.",
    wide: true,
  },
  connection: {
    title: "Reliez votre ordinateur",
    subtitle: "Téléchargez l'application : elle relie votre ordinateur toute seule.",
    wide: true,
  },
  workflows: {
    title: "Workflows",
    subtitle: "Des enchaînements d'étapes confiées à vos agents, avec des contrôles.",
    wide: true,
  },
  routines: {
    title: "Routines",
    subtitle: "Des tâches qui se lancent toutes seules, une fois ou régulièrement.",
    wide: true,
  },
  tools: {
    title: "Outils de l'entreprise",
    subtitle: "Connecteurs, plugins et navigateur que vos bureaux et vos agents peuvent utiliser.",
    wide: true,
  },
  deliverables: {
    title: "Livrables",
    subtitle: "Les fichiers produits par vos agents : pages, documents, schémas, tableaux…",
    wide: true,
  },
  day: {
    title: "Ma journée",
    subtitle: "Les chiffres de votre entreprise et l'utilisation de Claude.",
    wide: false,
  },
  settings: { title: "Réglages", subtitle: "Personnalisez Open Space", wide: false },
  tasks: {
    title: "Tâches",
    subtitle: "Notez vos idées, confiez-les à vos agents, validez leur travail.",
    wide: true,
  },
};

/** Raison pour laquelle la fenêtre ne peut pas être fermée maintenant, `undefined` si elle le peut. */
export function closeBlockedReason(
  panel: OpenPanel,
  activity: { hiring: boolean; building: boolean; officeAction?: boolean },
): string | undefined {
  // Fermer la Boutique démonterait l'agence de recrutement : le résultat du recrutement serait perdu.
  if (panel === "shop" && activity.hiring) return "Recrutement en cours…";
  // Idem pour « Construire une pièce » : la pièce construite fermerait une autre fenêtre ou ciblerait
  // la caméra sans que l'utilisateur l'ait demandé.
  if (panel === "build" && activity.building) return "Construction en cours…";
  // Une carte de « Mes bureaux » enregistre (renommer, ambiance, fermer) : ses contrôles désactivés font
  // perdre le focus au navigateur, Échap n'atteindrait plus la carte et fermerait toute la fenêtre.
  if (panel === "offices" && activity.officeAction) return "Enregistrement en cours…";
  return undefined;
}

/**
 * Le résultat d'une construction n'est pris en compte que si « Construire une pièce » est toujours la
 * fenêtre ouverte (défense : la fermeture est bloquée pendant la construction).
 */
export function acceptsBuiltRoom(openPanel: OpenPanel): boolean {
  return openPanel === "build";
}

/**
 * Où vit la région `aria-live` des annonces de connexion : l'en-tête, ou la fenêtre ouverte (le
 * reste de la page, en-tête compris, est inerte derrière `showModal()`). Un seul hôte à la fois :
 * pas de double annonce. Le tiroir héberge la sienne aussi : sur mobile il est modal.
 */
export function announcementHost(panel: OpenPanel): "header" | "window" {
  return panel === null ? "header" : "window";
}

/** Texte de la fenêtre Réglages (pas encore de réglages propres hors « Réglages avancés »). */
export const SETTINGS_HELP =
  "Les réglages arrivent bientôt. En attendant, les réglages techniques de la liaison avec votre ordinateur sont dans la section « Réglages avancés » ci-dessous.";
