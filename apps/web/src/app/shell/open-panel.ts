/**
 * État d'ouverture des fenêtres de la coque : état d'UI pur, sans React ni navigateur.
 * Une seule fenêtre est ouverte à la fois (`null` : aucune).
 */
import type { DeviceKind } from "@/features/bridge-connection/domain/desktop-download";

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
  "team",
] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export type OpenPanel = PanelId | null;

export type PanelAction = { type: "open"; panel: PanelId } | { type: "close" };

export function panelReducer(current: OpenPanel, action: PanelAction): OpenPanel {
  switch (action.type) {
    case "open":
      return action.panel;
    case "close":
      return null;
  }
}

/**
 * Garde des modifications non enregistrées (fiche d'un agent, consigne d'un bureau) : toute action qui
 * ferait quitter « Mon équipe » ou « Mes bureaux » (fermer, ouvrir une autre fenêtre) est retenue
 * (`warn`) tant qu'une saisie est en attente ; sinon elle s'applique (`apply`).
 */
export function guardPanelAction(
  current: OpenPanel,
  action: PanelAction,
  hasPendingChanges: boolean,
): "apply" | "warn" {
  const holdsDraft = current === "team" || current === "offices";
  const leaves = holdsDraft && panelReducer(current, action) !== current;
  return hasPendingChanges && leaves ? "warn" : "apply";
}

/** La saisie en attente de la fenêtre ouverte : consigne d'un bureau ou fiche d'un agent. */
export function holdsPendingDraft(
  panel: OpenPanel,
  drafts: { team: boolean; offices: boolean },
): boolean {
  if (panel === "offices") return drafts.offices;
  return panel === "team" && drafts.team;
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
    wide: false,
  },
  connection: {
    title: "Reliez votre ordinateur",
    subtitle: "Téléchargez l'application, puis saisissez le code qu'elle affiche.",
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
  team: { title: "Mon équipe", subtitle: "Vos agents, par bureau.", wide: true },
  tasks: {
    title: "Tâches",
    subtitle: "Notez vos idées, confiez-les à vos agents, validez leur travail.",
    wide: true,
  },
};

/** Sur mobile, rien à télécharger ni à saisir : le sous-titre de la liaison change (#252). */
export function connectionSubtitle(device: DeviceKind): string {
  return device === "mobile"
    ? "La liaison se fait depuis votre ordinateur."
    : PANEL_VIEWS.connection.subtitle;
}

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
 * pas de double annonce.
 */
export function announcementHost(panel: OpenPanel): "header" | "window" {
  return panel === null ? "header" : "window";
}

/** La fenêtre de liaison annonce son propre résultat (#252) : pas de seconde annonce. */
export function announcesConnection(panel: PanelId): boolean {
  return panel !== "connection";
}

/** Texte de la fenêtre Réglages, sous les réglages d'affichage (#245). */
export const SETTINGS_HELP =
  "Les réglages techniques de la liaison avec votre ordinateur sont dans la section « Réglages avancés » ci-dessous.";

/**
 * Où s'affichent les demandes d'autorisation : sur la page, dans la fenêtre ouverte, ou nulle part
 * jusqu'à sa fermeture. « Mon équipe » les accueille : on y suit les agents en direct, et une demande
 * sans réponse expire.
 */
export function permissionsPlacement(panel: OpenPanel): "page" | "window" | "hidden" {
  if (panel === null) return "page";
  return panel === "team" ? "window" : "hidden";
}
