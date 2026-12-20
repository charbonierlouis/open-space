import type { ClaudeConnectorCatalog } from "../application/ports/claude-connector-catalog";
import type { ClaudeConnectorLogin } from "../application/ports/claude-connector-login";
import type { ClaudeMcpCli } from "../application/ports/claude-mcp-cli";
import type { RawMcpServer } from "../domain/connectors/connector-catalog";
import type { McpServerConfiguration } from "../domain/connectors/connector-draft";

/** Catalogue de connecteurs piloté à la main : liste réglable, lectures comptées, échec simulable. */
export class FakeClaudeConnectorCatalog implements ClaudeConnectorCatalog {
  servers: RawMcpServer[] = [];
  reads = 0;
  failure: unknown;
  private gate: Promise<void> | undefined;
  private release: (() => void) | undefined;

  /** Les prochaines lectures attendent `open()`. */
  hold(): void {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }

  open(): void {
    this.release?.();
    this.gate = undefined;
  }

  async read(): Promise<readonly RawMcpServer[]> {
    this.reads += 1;
    const gate = this.gate;
    if (gate) await gate;
    if (this.failure !== undefined) throw this.failure;
    return this.servers.map((server) => ({ ...server }));
  }
}

/** Faux `claude mcp add-json` / `remove` : appels enregistrés, issues réglables. */
export class FakeClaudeMcpCli implements ClaudeMcpCli {
  readonly added: Array<{ name: string; configuration: McpServerConfiguration }> = [];
  readonly removed: string[] = [];
  addError: unknown;
  removeError: unknown;
  removeResult: "removed" | "not_found" = "removed";
  /** Appelée à chaque ajout réussi (ex. pour faire apparaître le serveur dans le catalogue). */
  onAdd: ((name: string) => void) | undefined;
  onRemove: ((name: string) => void) | undefined;

  async add(name: string, configuration: McpServerConfiguration): Promise<void> {
    if (this.addError !== undefined) throw this.addError;
    this.added.push({ name, configuration });
    this.onAdd?.(name);
  }

  async remove(name: string): Promise<"removed" | "not_found"> {
    if (this.removeError !== undefined) throw this.removeError;
    this.removed.push(name);
    this.onRemove?.(name);
    return this.removeResult;
  }
}

/** Faux terminal de connexion : noms démarrés, fermeture déclenchée à la main. */
export class FakeClaudeConnectorLogin implements ClaudeConnectorLogin {
  readonly started: string[] = [];
  error: unknown;
  /** Si défini, `start` rend cette promesse de fermeture. */
  closed: Promise<void> | undefined;

  async start(name: string): Promise<{ closed?: Promise<void> }> {
    if (this.error !== undefined) throw this.error;
    this.started.push(name);
    return this.closed === undefined ? {} : { closed: this.closed };
  }
}
