import { lstatSync } from "node:fs";
import path from "node:path";
import type {
  ClaudeConfigReader,
  ClaudeJsonContent,
  ConfigReading,
  ReadLimits,
} from "../../application/ports/claude-config-reader";
import type { Logger } from "../../application/ports/logger";
import type { WorkspaceFileSystem } from "../../application/ports/workspace-file-system";
import type {
  PluginInstall,
  ServerDeclaration,
} from "../../domain/tools/discovery/server-declaration";
import type { ClaudeConfigLocations } from "./claude-config-locations";
import { parseClaudeJson } from "./parse-claude-json";
import { parseInstalledPlugins } from "./parse-installed-plugins";
import { parseMcpServersFile } from "./parse-mcp-servers-file";

export interface FileClaudeConfigReaderOptions {
  /** Lecture bornée d'un fichier régulier (descripteur vérifié, lien final non suivi). */
  fs: Pick<WorkspaceFileSystem, "realPath" | "readFile">;
  locations: ClaudeConfigLocations;
  logger: Logger;
}

/** Nom du fichier de serveurs à la racine d'un projet. */
const PROJECT_MCP_FILE = ".mcp.json";

/**
 * Lecteur des configurations de Claude sur le disque, EN LECTURE SEULE (aucune écriture, aucune
 * création). Chaque fichier est lu avec une taille maximale. Un message d'erreur de `JSON.parse` (qui
 * peut citer un extrait du fichier) n'est jamais relayé ni journalisé : seuls l'état `invalid` et le
 * chemin de la source sont notés dans le terminal du bridge.
 */
export class FileClaudeConfigReader implements ClaudeConfigReader {
  constructor(private readonly options: FileClaudeConfigReaderOptions) {}

  readClaudeJson(limits: ReadLimits): Promise<ConfigReading<ClaudeJsonContent>> {
    return Promise.resolve(this.read(this.options.locations.claudeJson, limits, parseClaudeJson));
  }

  readProjectMcp(
    projectDirectory: string,
    limits: ReadLimits,
  ): Promise<ConfigReading<ServerDeclaration[]>> {
    const file = path.join(projectDirectory, PROJECT_MCP_FILE);
    // Le dossier d'un projet est écrit par les agents : un lien symbolique pourrait viser n'importe
    // quel fichier de l'ordinateur. Le fichier de l'utilisateur, lui, peut être un lien (dotfiles).
    return Promise.resolve(this.read(file, limits, parseMcpServersFile, { refuseLink: true }));
  }

  readDesktopConfig(limits: ReadLimits): Promise<ConfigReading<ServerDeclaration[]>> {
    const file = this.options.locations.desktopConfig;
    if (file === undefined) return Promise.resolve({ state: "absent" });
    return Promise.resolve(this.read(file, limits, parseMcpServersFile));
  }

  readInstalledPlugins(limits: ReadLimits): Promise<ConfigReading<PluginInstall[]>> {
    return Promise.resolve(
      this.read(this.options.locations.installedPlugins, limits, parseInstalledPlugins),
    );
  }

  private read<T>(
    file: string,
    limits: ReadLimits,
    parse: (data: unknown) => T | undefined,
    mode: { refuseLink?: boolean } = {},
  ): ConfigReading<T> {
    const reading = this.readState(file, limits, parse, mode);
    // Seuls l'état et le chemin de la source sont notés (jamais un extrait du fichier).
    if (reading.state !== "ok" && reading.state !== "absent") {
      this.options.logger.info(`Configuration de Claude : ${file} : ${reading.state}.`);
    }
    return reading;
  }

  /** Chemin du fichier dans son dossier RÉEL, le fichier lui-même n'étant jamais résolu. */
  private resolveBesideLink(file: string): string | null {
    const directory = this.options.fs.realPath(path.dirname(file));
    return directory === null ? null : path.join(directory, path.basename(file));
  }

  private readState<T>(
    file: string,
    limits: ReadLimits,
    parse: (data: unknown) => T | undefined,
    mode: { refuseLink?: boolean },
  ): ConfigReading<T> {
    try {
      if (mode.refuseLink && isSymbolicLink(file)) return { state: "unreadable" };
      // Fichier d'un projet : seul le DOSSIER est résolu ; le fichier est ouvert sans suivre de lien
      // (`O_NOFOLLOW` de `readFile`), ce qui ferme la course entre la vérification et la lecture.
      const real = mode.refuseLink ? this.resolveBesideLink(file) : this.options.fs.realPath(file);
      if (real === null) return { state: "absent" };
      const read = this.options.fs.readFile(real, limits.maxBytes);
      if (!read.ok) {
        switch (read.reason) {
          case "not_found":
            return { state: "absent" };
          case "too_large":
            return { state: "too_large" };
          default:
            return { state: "unreadable" };
        }
      }
      let data: unknown;
      try {
        data = JSON.parse(read.bytes.toString("utf8").replace(/^\uFEFF/, ""));
      } catch {
        // Le message de `JSON.parse` peut citer un extrait du fichier : jamais relayé.
        return { state: "invalid" };
      }
      const value = parse(data);
      return value === undefined ? { state: "invalid" } : { state: "ok", value };
    } catch {
      return { state: "unreadable" };
    }
  }
}

function isSymbolicLink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}
