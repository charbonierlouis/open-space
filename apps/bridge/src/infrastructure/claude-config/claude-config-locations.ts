import path from "node:path";

/** Emplacements des fichiers de configuration de Claude lus par le bridge (#148, réduit par #290). */
export interface ClaudeConfigLocations {
  /** Registre des plugins installés de Claude Code. */
  installedPlugins: string;
}

export interface LocateInput {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
}

/**
 * Emplacement du registre des plugins de Claude Code, sans toucher au disque. `CLAUDE_CONFIG_DIR`, s'il
 * est défini, remplace `~/.claude` : `plugins/` y est alors cherché. Les connecteurs MCP ne se lisent
 * plus dans les fichiers (`~/.claude.json`, Claude Desktop) : ils viennent de Claude Code lui-même.
 */
export function locateClaudeConfig({ home, env }: LocateInput): ClaudeConfigLocations {
  const configured = env.CLAUDE_CONFIG_DIR?.trim();
  const installedPlugins = path.join(
    configured ? path.resolve(configured) : path.join(home, ".claude"),
    "plugins",
    "installed_plugins.json",
  );
  return { installedPlugins };
}
