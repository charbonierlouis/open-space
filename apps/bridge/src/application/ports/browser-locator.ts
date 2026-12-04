/**
 * Recherche d'un navigateur utilisable sur cet ordinateur, SANS effet de bord (rien n'est lancé ni
 * téléchargé) : exécutable configuré (`OPEN_SPACE_BROWSER_EXECUTABLE`), Chrome ou Edge installé,
 * Chromium déjà téléchargé par le bridge.
 */
export interface BrowserLocator {
  /** Chemin absolu de l'exécutable à lancer, `null` si aucun navigateur n'est utilisable. */
  locate(): string | null;
}
