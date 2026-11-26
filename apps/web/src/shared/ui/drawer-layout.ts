/**
 * Géométrie du tiroir latéral et de ce qui l'entoure (barre d'actions, boutons de caméra, pilule du
 * bureau ciblé). Fonctions pures : pas de React ni de navigateur.
 *
 * Tiroir ouvert en mode latéral, l'espace libre est la bande à gauche du tiroir. La barre d'actions
 * (3 boutons dès 640 px) y est centrée, les boutons de caméra sont posés **au-dessus** de la barre au
 * bord droit de cette bande : à 820 px la bande (372 px) contient tout juste la barre (312 px) et
 * ses marges, un emplacement à côté de la barre ne tiendrait plus.
 *
 * Choix du seuil : sous 820 px la barre ne tient plus à côté du tiroir. Plutôt que de réduire le
 * tiroir (le formulaire de la fiche serait trop étroit), le tiroir devient une feuille plein écran
 * modale : la barre et la caméra sont alors cachées derrière, il n'y a rien à chevaucher.
 */

/** Largeur du tiroir latéral (26 rem). */
export const DRAWER_WIDTH = 416;
/** Marge du tiroir au bord droit de la fenêtre (1 rem) ; même marge entre le tiroir et l'espace libre. */
export const DRAWER_EDGE = 16;
/** Barre d'actions à 3 boutons (3 × 96 + 2 × 4 + 2 × 8). */
export const ACTION_BAR_WIDTH = 312;
/** Hauteur de la barre d'actions et sa distance au bas de la fenêtre. */
export const ACTION_BAR_HEIGHT = 112;
export const ACTION_BAR_BOTTOM = 24;
/** Largeur de la colonne des boutons de caméra. */
export const CAMERA_WIDTH = 44;
const CAMERA_GAP = 16;
const PILL_LEFT = 24;

/** Largeur (px) à partir de laquelle la barre d'actions tient à côté du tiroir. */
export const DRAWER_SIDE_MIN_WIDTH = 820;
/** Requête média de la feuille modale (la même que le seuil ci-dessus). */
export const DRAWER_SHEET_QUERY = `(max-width: ${DRAWER_SIDE_MIN_WIDTH - 1}px)`;

export type DrawerMode = "side" | "sheet";

export function drawerMode(viewportWidth: number): DrawerMode {
  return viewportWidth < DRAWER_SIDE_MIN_WIDTH ? "sheet" : "side";
}

/** Nouveau mode à adopter quand la requête de la feuille change, `null` si le mode courant convient. */
export function drawerModeSwitch(
  current: DrawerMode,
  sheetQueryMatches: boolean,
): DrawerMode | null {
  const wanted: DrawerMode = sheetQueryMatches ? "sheet" : "side";
  return wanted === current ? null : wanted;
}

/** « Voir son poste » : la feuille modale cache la scène, elle se ferme ; le tiroir latéral reste ouvert. */
export function closesDrawerOnViewPost(mode: DrawerMode): boolean {
  return mode === "sheet";
}

/** Positions (px) à donner à la coque quand le tiroir latéral est ouvert. */
export interface SideLayout {
  /** Abscisse du centre de la barre d'actions : le milieu de l'espace libre. */
  readonly barCenterX: number;
  /** Distance du bord droit de la fenêtre à celui de la colonne de caméra. */
  readonly cameraRight: number;
  /** Distance du bas de la fenêtre au bas de la colonne de caméra (au-dessus de la barre). */
  readonly cameraBottom: number;
  /** Largeur maximale de la pilule du bureau ciblé, posée à 24 px du bord gauche. */
  readonly pillMaxWidth: number;
}

/** Agencement du mode latéral, `null` en mode feuille (rien d'autre n'est visible). */
export function sideLayout(viewportWidth: number): SideLayout | null {
  if (drawerMode(viewportWidth) === "sheet") return null;
  const free = viewportWidth - DRAWER_WIDTH - 2 * DRAWER_EDGE;
  return {
    barCenterX: free / 2,
    cameraRight: DRAWER_WIDTH + 2 * DRAWER_EDGE,
    cameraBottom: ACTION_BAR_BOTTOM + ACTION_BAR_HEIGHT + CAMERA_GAP,
    pillMaxWidth: free - PILL_LEFT,
  };
}
