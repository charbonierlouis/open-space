import type { AppUpdatePreparation, AppUpdater } from "../application/ports/app-updater";

/** Ce qu'on utilise de l'`autoUpdater` d'`electron-updater` (le vrai est injecté par `main.ts`). */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<{
    isUpdateAvailable?: boolean;
    updateInfo: { version: string };
  } | null>;
  downloadUpdate(): Promise<unknown>;
  on(event: "download-progress", listener: (info: { percent: number }) => void): unknown;
  off(event: "download-progress", listener: (info: { percent: number }) => void): unknown;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface ElectronAppUpdaterOptions {
  autoUpdater: AutoUpdaterLike;
  /** `app.isPackaged` : en développement, il n'y a rien à mettre à jour. */
  isPackaged: boolean;
  /** Appelée juste avant `quitAndInstall` (la coque laisse alors Electron quitter normalement). */
  beforeQuitAndInstall?: () => void;
}

/** Version publiée acceptée : semver strict `X.Y.Z` (une préversion n'est jamais installée d'office). */
const STRICT_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Adapter du port `AppUpdater` sur `electron-updater`, alimenté par les Releases GitHub
 * (`app-update.yml` généré à l'empaquetage, #81). Recherche et téléchargement sont lancés par la coque
 * (vérification périodique) ou par le site ; l'installation n'a lieu que sur `quitAndInstall`
 * (entrée du menu ou site), jamais d'office. En développement, la recherche rend « à jour » ; un
 * échec rend « échec », jamais une exception.
 *
 * `autoInstallOnAppQuit` reste faux : « Quitter » se termine par l'arrêt propre du bridge puis
 * `app.exit()` (ni `before-quit` ni `will-quit`), chemin sur lequel l'installation à la sortie
 * d'electron-updater n'est pas garantie ; et une installation déclenchée par une simple fermeture
 * (fin de session) ne serait pas voulue. Installer passe par le menu ou le site.
 */
export class ElectronAppUpdater implements AppUpdater {
  constructor(private readonly options: ElectronAppUpdaterOptions) {
    options.autoUpdater.autoDownload = false;
    options.autoUpdater.autoInstallOnAppQuit = false;
  }

  async prepare(onProgress: (percent: number) => void): Promise<AppUpdatePreparation> {
    const { autoUpdater, isPackaged } = this.options;
    if (!isPackaged) return { kind: "up_to_date" };
    const listener = (info: { percent: number }): void => onProgress(info.percent);
    try {
      const check = await autoUpdater.checkForUpdates();
      if (!check?.isUpdateAvailable) return { kind: "up_to_date" };
      const version = check.updateInfo.version;
      if (!STRICT_VERSION.test(version)) return { kind: "failed" };
      autoUpdater.on("download-progress", listener);
      await autoUpdater.downloadUpdate();
      return { kind: "ready", version };
    } catch {
      return { kind: "failed" };
    } finally {
      autoUpdater.off("download-progress", listener);
    }
  }

  quitAndInstall(): void {
    this.options.beforeQuitAndInstall?.();
    // Pas d'installation silencieuse forcée, mais relance de l'application ensuite.
    this.options.autoUpdater.quitAndInstall(false, true);
  }
}
