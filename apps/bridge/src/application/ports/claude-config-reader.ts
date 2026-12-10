import type { DiscoverySourceState } from "@open-space/shared/domain";
import type {
  PluginInstall,
  ServerDeclaration,
} from "../../domain/tools/discovery/server-declaration";

/** Bornes d'une lecture. */
export interface ReadLimits {
  /** Taille maximale lue pour un fichier ; au-delà : `too_large`, rien n'en est lu. */
  maxBytes: number;
}

/** Résultat de la lecture d'une source : son contenu, ou son état (jamais un extrait du fichier). */
export type ConfigReading<T> =
  { state: "ok"; value: T } | { state: Exclude<DiscoverySourceState, "ok"> };

/** Serveurs de `~/.claude.json` : portée utilisateur, et portée projet (par chemin de projet). */
export interface ClaudeJsonContent {
  user: ServerDeclaration[];
  /** `path` est le chemin du projet tel que Claude le note : il ne quitte jamais le bridge. */
  projects: Array<{ path: string; servers: ServerDeclaration[] }>;
}

/**
 * Lecture, EN LECTURE SEULE, des configurations de Claude Code et de Claude Desktop (#148) : aucune
 * méthode d'écriture. Ne lève pas : un fichier absent, illisible, trop gros ou invalide donne son
 * état. Un message d'erreur de `JSON.parse` (qui peut citer un extrait du fichier) n'est ni relayé ni
 * journalisé.
 */
export interface ClaudeConfigReader {
  /** `~/.claude.json` (ou `$CLAUDE_CONFIG_DIR/.claude.json`) : serveurs de l'utilisateur et des projets. */
  readClaudeJson(limits: ReadLimits): Promise<ConfigReading<ClaudeJsonContent>>;
  /** `.mcp.json` à la racine d'un projet. */
  readProjectMcp(
    projectDirectory: string,
    limits: ReadLimits,
  ): Promise<ConfigReading<ServerDeclaration[]>>;
  /** `claude_desktop_config.json` (emplacement selon le système). */
  readDesktopConfig(limits: ReadLimits): Promise<ConfigReading<ServerDeclaration[]>>;
  /** Registre des plugins installés de Claude Code. */
  readInstalledPlugins(limits: ReadLimits): Promise<ConfigReading<PluginInstall[]>>;
}
