// Réglages de la coque, conservés d'un lancement à l'autre.

export interface ShellSettings {
  /** Racine des espaces de travail choisie ; `null` : le dossier Documents de l'utilisateur. */
  readonly workspaceRoot: string | null;
  /** Lancer la coque à l'ouverture de session du système. */
  readonly launchAtLogin: boolean;
  /** L'accueil du premier lancement (#80) a été montré : les lancements suivants restent silencieux. */
  readonly welcomeShown: boolean;
}

export const DEFAULT_SHELL_SETTINGS: ShellSettings = {
  workspaceRoot: null,
  launchAtLogin: false,
  welcomeShown: false,
};

/** Chemin absolu POSIX (`/…`), Windows (`C:\…`, `C:/…`) ou UNC (`\\…`) : sans module Node. */
const isAbsolutePath = (value: string): boolean => /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(value);

/**
 * Relit des réglages venus du disque, donc non fiables : champ par champ, ce qui est invalide
 * retombe sur la valeur par défaut (une racine relative n'est jamais acceptée).
 */
export function parseShellSettings(raw: unknown): ShellSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return DEFAULT_SHELL_SETTINGS;
  const { workspaceRoot, launchAtLogin, welcomeShown } = raw as Record<string, unknown>;
  return {
    workspaceRoot:
      typeof workspaceRoot === "string" && isAbsolutePath(workspaceRoot) ? workspaceRoot : null,
    launchAtLogin: launchAtLogin === true,
    welcomeShown: welcomeShown === true,
  };
}

export function withWorkspaceRoot(settings: ShellSettings, workspaceRoot: string): ShellSettings {
  return { ...settings, workspaceRoot };
}

export function withLaunchAtLogin(settings: ShellSettings, launchAtLogin: boolean): ShellSettings {
  return { ...settings, launchAtLogin };
}

export function withWelcomeShown(settings: ShellSettings): ShellSettings {
  return { ...settings, welcomeShown: true };
}

/** Racine transmise au bridge : celle choisie, sinon le dossier Documents. */
export function effectiveWorkspaceRoot(settings: ShellSettings, documentsDir: string): string {
  return settings.workspaceRoot ?? documentsDir;
}
