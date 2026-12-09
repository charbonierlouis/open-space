import type { DesktopSystem } from "../domain/desktop-download";

const REPOSITORY = "charbonierlouis/open-space";

/**
 * Où trouver l'application de bureau (#82) : la dernière Release GitHub du dépôt. Les installeurs
 * de #81 portent la version dans leur nom (`apps/desktop/electron-builder.config.mjs`) : on les
 * reconnaît par motif, sans les accrocher à une version. Les fichiers annexes (`.blockmap`, `.zip`
 * de mise à jour, `latest*.yml`) ne correspondent à aucun motif.
 */
export const DESKTOP_RELEASES = {
  /** API publique (sans jeton). */
  apiUrl: `https://api.github.com/repos/${REPOSITORY}/releases/latest`,
  /** Repli : la page de la dernière Release, où l'utilisateur choisit lui-même. */
  fallbackUrl: `https://github.com/${REPOSITORY}/releases/latest`,
  patterns: {
    "mac-arm64": /-mac-arm64\.dmg$/,
    "mac-x64": /-mac-x64\.dmg$/,
    windows: /-Setup-.+\.exe$/,
    linux: /\.AppImage$/,
  } satisfies Record<DesktopSystem, RegExp>,
} as const;
