export type BrowserInstallResult = { ok: true } | { ok: false };

/**
 * Téléchargement de Chromium dans le dossier des navigateurs du bridge. Appelé SEULEMENT après
 * l'accord de l'utilisateur dans le terminal (`LocalConsent`) ; sans shell.
 */
export interface BrowserInstaller {
  /** Dossier où Chromium est installé (affiché dans la demande). */
  readonly directory: string;
  /** Télécharge ; `signal` l'interrompt (arrêt du bridge). Ne lève pas pour un échec de téléchargement. */
  install(signal: AbortSignal): Promise<BrowserInstallResult>;
}
