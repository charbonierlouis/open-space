import type { DiscoverySourceState } from "@open-space/shared/domain";
import type { DesktopConfig } from "../../domain/connectors/desktop/parse-desktop-config";
import type { PluginInstall } from "../../domain/tools/discovery/server-declaration";

/** Bornes d'une lecture. */
export interface ReadLimits {
  /** Taille maximale lue pour un fichier ; au-delà : `too_large`, rien n'en est lu. */
  maxBytes: number;
}

/** Résultat de la lecture d'une source : son contenu, ou son état (jamais un extrait du fichier). */
export type ConfigReading<T> =
  { state: "ok"; value: T } | { state: Exclude<DiscoverySourceState, "ok"> };

/** Lecture de Claude Desktop : un état, ou « non prise en charge » (plateforme sans Claude Desktop). */
export type DesktopConfigReading = ConfigReading<DesktopConfig> | { state: "unsupported" };

/**
 * Lecture, EN LECTURE SEULE, du registre des plugins installés de Claude Code (#148, réduit aux
 * plugins par #290) : aucune méthode d'écriture. Ne lève pas : un fichier absent, illisible, trop
 * gros ou invalide donne son état. Un message d'erreur de `JSON.parse` (qui peut citer un extrait du
 * fichier) n'est ni relayé ni journalisé.
 */
export interface ClaudeConfigReader {
  /** Registre des plugins installés de Claude Code. */
  readInstalledPlugins(limits: ReadLimits): Promise<ConfigReading<PluginInstall[]>>;
  /**
   * Configuration de Claude Desktop (`mcpServers`), lue pour l'import (#355). `unsupported` sous Linux
   * et autres : aucun fichier n'est lu.
   */
  readDesktopConfig(limits: ReadLimits): Promise<DesktopConfigReading>;
}
