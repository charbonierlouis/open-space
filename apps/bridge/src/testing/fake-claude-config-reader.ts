import type {
  ClaudeConfigReader,
  DesktopConfigReading,
  ConfigReading,
  ReadLimits,
} from "../application/ports/claude-config-reader";
import type { DiscoveryEntryIds } from "../application/ports/discovery-entry-ids";
import type { PluginInstall } from "../domain/tools/discovery/server-declaration";

/**
 * Lecteur du registre des plugins en mémoire : la source est réglée par le test (absente par défaut).
 * Il ne sait que LIRE (le port n'a aucune méthode d'écriture) et note chaque lecture.
 */
export class FakeClaudeConfigReader implements ClaudeConfigReader {
  plugins: ConfigReading<PluginInstall[]> = { state: "absent" };
  desktop: DesktopConfigReading = { state: "absent" };
  /** Lectures effectuées, dans l'ordre. */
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

  async readInstalledPlugins(limits: ReadLimits): Promise<ConfigReading<PluginInstall[]>> {
    this.calls.push("plugins");
    this.limits.push(limits);
    if (this.gate) await this.gate;
    if (this.failWith !== undefined) throw this.failWith;
    return this.plugins;
  }
  async readDesktopConfig(limits: ReadLimits): Promise<DesktopConfigReading> {
    this.calls.push("desktop");
    this.limits.push(limits);
    if (this.gate) await this.gate;
    if (this.failWith !== undefined) throw this.failWith;
    return this.desktop;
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
