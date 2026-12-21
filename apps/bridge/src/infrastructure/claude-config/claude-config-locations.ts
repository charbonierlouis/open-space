import path from "node:path";

/** Emplacements des fichiers de configuration de Claude lus par le bridge (#148, réduit par #290). */
export interface ClaudeConfigLocations {
  /** Registre des plugins installés de Claude Code. */
  installedPlugins: string;
  /** Configuration de Claude Desktop ; absente (`undefined`) si la plateforme n'en a pas. */
  desktopConfig: string | undefined;
}

export interface LocateInput {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}

/**
 * Configuration de Claude Desktop : `%APPDATA%\Claude` sous Windows (absente sans `APPDATA`),
 * `~/Library/Application Support/Claude` sous macOS, absente ailleurs.
 *
 * Installation MSIX (Microsoft Store) : Windows peut virtualiser ce fichier sous
 * `%LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming\Claude\`. Non cherché ici : l'emplacement
 * n'a pas pu être confirmé sur une vraie installation et le résoudre exige de parcourir le disque
 * (cette fonction n'y touche pas). À reprendre si le cas est confirmé.
 */
function desktopConfigPath(
  home: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): string | undefined {
  const file = "claude_desktop_config.json";
  if (platform === "win32") {
    const appData = env.APPDATA?.trim();
    return appData ? path.join(appData, "Claude", file) : undefined;
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", "Claude", file);
  }
  return undefined;
}

/**
 * Emplacement du registre des plugins de Claude Code, sans toucher au disque. `CLAUDE_CONFIG_DIR`, s'il
 * est défini, remplace `~/.claude` : `plugins/` y est alors cherché. Les connecteurs MCP ne se lisent
 * plus dans les fichiers (`~/.claude.json`, Claude Desktop) : ils viennent de Claude Code lui-même.
 */
export function locateClaudeConfig({ home, env, platform }: LocateInput): ClaudeConfigLocations {
  const configured = env.CLAUDE_CONFIG_DIR?.trim();
  const installedPlugins = path.join(
    configured ? path.resolve(configured) : path.join(home, ".claude"),
    "plugins",
    "installed_plugins.json",
  );
  return { installedPlugins, desktopConfig: desktopConfigPath(home, env, platform) };
}
