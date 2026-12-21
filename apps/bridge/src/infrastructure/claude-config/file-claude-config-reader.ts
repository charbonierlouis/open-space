import type {
  ClaudeConfigReader,
  ConfigReading,
  DesktopConfigReading,
  ReadLimits,
} from "../../application/ports/claude-config-reader";
import type { Logger } from "../../application/ports/logger";
import type { WorkspaceFileSystem } from "../../application/ports/workspace-file-system";
import { parseDesktopConfig } from "../../domain/connectors/desktop/parse-desktop-config";
import type { PluginInstall } from "../../domain/tools/discovery/server-declaration";
import type { ClaudeConfigLocations } from "./claude-config-locations";
import { parseInstalledPlugins } from "./parse-installed-plugins";

export interface FileClaudeConfigReaderOptions {
  /** Lecture bornée d'un fichier régulier (descripteur vérifié, lien final non suivi). */
  fs: Pick<WorkspaceFileSystem, "realPath" | "readFile">;
  locations: ClaudeConfigLocations;
  logger: Logger;
}

/**
 * Lecteur des configurations de Claude sur le disque, EN LECTURE SEULE (aucune écriture, aucune
 * création). Chaque fichier est lu avec une taille maximale. Un message d'erreur de `JSON.parse` (qui
 * peut citer un extrait du fichier) n'est jamais relayé ni journalisé : seuls l'état `invalid` et le
 * chemin de la source sont notés dans le terminal du bridge.
 */
export class FileClaudeConfigReader implements ClaudeConfigReader {
  constructor(private readonly options: FileClaudeConfigReaderOptions) {}

  readInstalledPlugins(limits: ReadLimits): Promise<ConfigReading<PluginInstall[]>> {
    return Promise.resolve(
      this.read(this.options.locations.installedPlugins, limits, parseInstalledPlugins),
    );
  }

  readDesktopConfig(limits: ReadLimits): Promise<DesktopConfigReading> {
    const file = this.options.locations.desktopConfig;
    if (file === undefined) return Promise.resolve({ state: "unsupported" });
    return Promise.resolve(
      this.read(file, limits, (data) => {
        const parsed = parseDesktopConfig(data);
        return parsed.ok
          ? { declarations: parsed.declarations, truncated: parsed.truncated }
          : undefined;
      }),
    );
  }

  private read<T>(
    file: string,
    limits: ReadLimits,
    parse: (data: unknown) => T | undefined,
  ): ConfigReading<T> {
    const reading = this.readState(file, limits, parse);
    // Seuls l'état et le chemin de la source sont notés (jamais un extrait du fichier).
    if (reading.state !== "ok" && reading.state !== "absent") {
      this.options.logger.info(`Configuration de Claude : ${file} : ${reading.state}.`);
    }
    return reading;
  }

  private readState<T>(
    file: string,
    limits: ReadLimits,
    parse: (data: unknown) => T | undefined,
  ): ConfigReading<T> {
    try {
      // Le fichier de l'utilisateur peut être un lien (dotfiles) : il est résolu.
      const real = this.options.fs.realPath(file);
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
