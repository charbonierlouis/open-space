/** Ouvertures dans les applications du système. */
export interface SystemOpener {
  /** Ouvre une URL http(s) dans le navigateur par défaut. */
  openExternal(url: string): Promise<void>;
  /** Montre le fichier des journaux. */
  showLogs(): Promise<void>;
}
