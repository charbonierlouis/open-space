import type {
  ClaudeConfigReader,
  ClaudeJsonContent,
  ConfigReading,
  ReadLimits,
} from "../application/ports/claude-config-reader";
import type { DiscoveryEntryIds } from "../application/ports/discovery-entry-ids";
import type {
  PluginInstall,
  ServerDeclaration,
} from "../domain/tools/discovery/server-declaration";

/**
 * Lecteur de configurations de Claude en mémoire : chaque source est réglée par le test (absente par
 * défaut). Il ne sait que LIRE (le port n'a aucune méthode d'écriture) et note chaque lecture.
 */
export class FakeClaudeConfigReader implements ClaudeConfigReader {
  claudeJson: ConfigReading<ClaudeJsonContent> = { state: "absent" };
  desktop: ConfigReading<ServerDeclaration[]> = { state: "absent" };
  plugins: ConfigReading<PluginInstall[]> = { state: "absent" };
  /** `.mcp.json` par dossier de projet (absent par défaut). */
  readonly projectMcp = new Map<string, ConfigReading<ServerDeclaration[]>>();
  /** Lectures effectuées, dans l'ordre : `claude.json`, `mcp:<dossier>`, `desktop`, `plugins`. */
  readonly calls: string[] = [];
  /** Bornes reçues à chaque lecture. */
  readonly limits: ReadLimits[] = [];
  /** Si défini, chaque lecture échoue avec cette erreur (un adapter ne devrait jamais lever). */
  failWith: unknown;
  private gate: Promise<void> | undefined;

  /** Suspend les lectures jusqu'à l'appel de la fonction renvoyée (découverte « en cours »). */
  hold(): () => void {
    let open!: () => void;
    this.gate = new Promise<void>((resolve) => {
      open = () => {
        this.gate = undefined;
        resolve();
      };
    });
    return open;
  }

  readClaudeJson(limits: ReadLimits): Promise<ConfigReading<ClaudeJsonContent>> {
    return this.read("claude.json", limits, () => this.claudeJson);
  }

  readProjectMcp(
    directory: string,
    limits: ReadLimits,
  ): Promise<ConfigReading<ServerDeclaration[]>> {
    return this.read(
      `mcp:${directory}`,
      limits,
      () => this.projectMcp.get(directory) ?? { state: "absent" },
    );
  }

  readDesktopConfig(limits: ReadLimits): Promise<ConfigReading<ServerDeclaration[]>> {
    return this.read("desktop", limits, () => this.desktop);
  }

  readInstalledPlugins(limits: ReadLimits): Promise<ConfigReading<PluginInstall[]>> {
    return this.read("plugins", limits, () => this.plugins);
  }

  private async read<T>(call: string, limits: ReadLimits, result: () => T): Promise<T> {
    this.calls.push(call);
    this.limits.push(limits);
    if (this.gate) await this.gate;
    if (this.failWith !== undefined) throw this.failWith;
    return result();
  }
}

/** Identifiants d'entrée prévisibles : `entry-1`, `entry-2`… */
export class FakeDiscoveryEntryIds implements DiscoveryEntryIds {
  private count = 0;

  newEntryId(): string {
    this.count += 1;
    return `entry-${this.count}`;
  }
}
