import path from "node:path";

/** Emplacements des fichiers de configuration de Claude sur cet ordinateur. */
export interface ClaudeConfigLocations {
  /** `~/.claude.json`, ou `$CLAUDE_CONFIG_DIR/.claude.json`. */
  claudeJson: string;
  /** Registre des plugins installés de Claude Code. */
  installedPlugins: string;
  /** `claude_desktop_config.json` ; absent si le système n'a pas d'emplacement connu. */
  desktopConfig: string | undefined;
}

export interface LocateInput {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}

const DESKTOP_FILE = "claude_desktop_config.json";

/**
 * Emplacements des configurations de Claude, sans toucher au disque. `CLAUDE_CONFIG_DIR`, s'il est
 * défini, remplace `~/.claude` : `.claude.json` et `plugins/` y sont alors cherchés. Claude Desktop :
 * macOS `~/Library/Application Support/Claude/`, Windows `%APPDATA%\Claude\`, Linux `~/.config/Claude/`
 * (lu au mieux : il n'existe pas d'application officielle, la source y est le plus souvent absente) ;
 * ailleurs, aucun emplacement.
 */
export function locateClaudeConfig({ home, env, platform }: LocateInput): ClaudeConfigLocations {
  const configured = env.CLAUDE_CONFIG_DIR?.trim();
  const claudeJson = configured
    ? path.join(path.resolve(configured), ".claude.json")
    : path.join(home, ".claude.json");
  const installedPlugins = path.join(
    configured ? path.resolve(configured) : path.join(home, ".claude"),
    "plugins",
    "installed_plugins.json",
  );
  return { claudeJson, installedPlugins, desktopConfig: desktopConfigOf(home, env, platform) };
}

function desktopConfigOf(
  home: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): string | undefined {
  switch (platform) {
    case "darwin":
      return path.join(home, "Library", "Application Support", "Claude", DESKTOP_FILE);
    case "win32": {
      const appData = env.APPDATA?.trim();
      return appData ? path.win32.join(appData, "Claude", DESKTOP_FILE) : undefined;
    }
    case "linux":
      return path.join(home, ".config", "Claude", DESKTOP_FILE);
    default:
      return undefined;
  }
}
