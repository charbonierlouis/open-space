import path from "node:path";

/** Fichiers lus par le processus principal de la coque. */
export interface ShellPaths {
  /** Script hôte du bridge, exécuté dans un `utilityProcess`. */
  hostPath: string;
  /** Préchargement (CommonJS) de la fenêtre d'accord local (#156). */
  consentPreloadPath: string;
  /** Page de la fenêtre d'accord local. */
  consentHtmlPath: string;
  /** Icônes et page d'accord. */
  assetsDir: string;
}

/**
 * Chemins des fichiers de la coque à partir du dossier de `main.js` (`dist`). En développement
 * comme empaquetée (#81), `dist` et `assets` sont voisins : dans le paquet, ou dans l'archive asar
 * (`resources/app.asar/dist` et `resources/app.asar/assets`), qu'Electron lit comme un dossier.
 */
export function shellPaths(distDir: string): ShellPaths {
  const assetsDir = path.join(distDir, "..", "assets");
  return {
    hostPath: path.join(distDir, "bridge-host.js"),
    consentPreloadPath: path.join(distDir, "consent-preload.cjs"),
    consentHtmlPath: path.join(assetsDir, "consent", "consent.html"),
    assetsDir,
  };
}
