import type { DesktopSystem } from "../domain/desktop-download";

const REPOSITORY = "charbonierlouis/open-space";

/** Dépôt des Releases de l'application de bureau (#82). */
export const DESKTOP_RELEASES = {
  repository: REPOSITORY,
  /** Page de la dernière Release, où l'utilisateur peut tout choisir lui-même. */
  latestPageUrl: `https://github.com/${REPOSITORY}/releases/latest`,
} as const;

/**
 * Noms des installeurs : FIXES, sans version, comme dans `apps/desktop/electron-builder.config.mjs`
 * (un test de cohérence y veille). Les renommer ici sans y toucher casse le bouton « Télécharger ».
 */
const INSTALLER_NAMES: Record<DesktopSystem, string> = {
  "mac-arm64": "Open-Space-mac-arm64.dmg",
  "mac-x64": "Open-Space-mac-x64.dmg",
  windows: "Open-Space-Setup.exe",
  linux: "Open-Space-linux-x86_64.AppImage",
};

/** Liens statiques : GitHub redirige `latest/download/<nom>` vers le fichier de la dernière Release. */
export const DESKTOP_DOWNLOAD_URLS: Readonly<Record<DesktopSystem, string>> = {
  "mac-arm64": downloadUrl("mac-arm64"),
  "mac-x64": downloadUrl("mac-x64"),
  windows: downloadUrl("windows"),
  linux: downloadUrl("linux"),
};

function downloadUrl(system: DesktopSystem): string {
  return `${DESKTOP_RELEASES.latestPageUrl}/download/${INSTALLER_NAMES[system]}`;
}
