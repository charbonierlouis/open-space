import { startup, type McpServerStatus } from "@anthropic-ai/claude-agent-sdk";
import { connectorFingerprint, type McpServerConfigShape } from "./connector-fingerprint";
import type { RawMcpServer } from "../../domain/connectors/connector-catalog";
import type { ClaudeConnectorCatalog } from "../../application/ports/claude-connector-catalog";
import { defaultRemoveDir, withIdleQuery, type RemoveDirFn, type StartupFn } from "./idle-query";
import type { UserMcpState } from "./user-mcp-options";

/** Sans politique fournie : mode `user`, aucun plugin connu (les tests et un bridge sans lecture préalable). */
const DEFAULT_USER_MCP: UserMcpState = {
  ensureFresh: () => Promise.resolve(),
  snapshot: () => ({ mode: "user", plugins: [] }),
};

export interface ConnectorCatalogOptions {
  /** Binaire Claude à lancer (#81) ; absent, celui du SDK. */
  claudeExecutable?: string;
  /** Délai entre deux lectures (ms). Les connecteurs claude.ai arrivent 3 à 10 s après le démarrage. */
  retryDelayMs?: number;
  /** Nombre maximal de lectures. */
  maxRounds?: number;
  /** Lectures consécutives identiques, sans serveur en attente, pour conclure que la liste est stable. */
  stableRounds?: number;
  /** Attente injectable pour les tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Politique des réglages `user` (verrous gérés en vigueur, plugins à couper). */
  userMcp?: UserMcpState;
}

const DEFAULTS = { retryDelayMs: 1_000, maxRounds: 14, stableRounds: 3 };

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms).unref());

/** Réduit un serveur du SDK à ce que le bridge en tire (jamais les arguments ni les en-têtes). */
function rawServerOf(server: McpServerStatus): RawMcpServer {
  const config = server.config as McpServerConfigShape | undefined;
  const transport = config?.type ?? (config?.command === undefined ? undefined : "stdio");
  const fingerprint = connectorFingerprint(config);
  return {
    name: server.name,
    status: server.status,
    ...(fingerprint === undefined ? {} : { fingerprint }),
    ...(server.source === undefined ? {} : { source: server.source }),
    ...(transport === undefined ? {} : { transport }),
    ...(config?.command === undefined ? {} : { command: config.command }),
    // L'adresse du proxy claude.ai est interne à Claude Code : seule celle d'un serveur http ou sse sert.
    ...(config?.url === undefined || (transport !== "http" && transport !== "sse")
      ? {}
      : { url: config.url }),
  };
}

/** Empreinte d'une lecture : change dès qu'un serveur apparaît, disparaît ou change d'état. */
const signatureOf = (servers: readonly RawMcpServer[]): string =>
  JSON.stringify(servers.map((s) => [s.name, s.status, s.source]));

/**
 * Adapter du port `ClaudeConnectorCatalog` : lit `mcpServerStatus()` d'une session SANS tour de
 * modèle (`startup()`, aucun jeton consommé), avec les réglages `user` (D3) pour voir les serveurs de
 * `~/.claude.json` ; les connecteurs claude.ai du compte sont vus de toute façon. Relit jusqu'à ce
 * qu'aucun serveur ne soit en attente ET que la liste soit restée identique `stableRounds` lectures
 * de suite (les connecteurs claude.ai arrivent après les autres), dans la limite de `maxRounds`.
 * Rend les serveurs bruts : le filtrage sur `source` est une règle du domaine.
 */
export class ClaudeSdkConnectorCatalog implements ClaudeConnectorCatalog {
  private readonly settings: Required<
    Omit<ConnectorCatalogOptions, "claudeExecutable" | "userMcp">
  >;
  private readonly claudeExecutable: string | undefined;
  private readonly userMcp: UserMcpState;

  constructor(
    private readonly startupFn: StartupFn = (params) => startup(params),
    private readonly removeDir: RemoveDirFn = defaultRemoveDir,
    options: ConnectorCatalogOptions = {},
  ) {
    this.claudeExecutable = options.claudeExecutable;
    this.userMcp = options.userMcp ?? DEFAULT_USER_MCP;
    this.settings = {
      retryDelayMs: options.retryDelayMs ?? DEFAULTS.retryDelayMs,
      maxRounds: options.maxRounds ?? DEFAULTS.maxRounds,
      stableRounds: options.stableRounds ?? DEFAULTS.stableRounds,
      sleep: options.sleep ?? wait,
    };
  }

  read(signal?: AbortSignal): Promise<readonly RawMcpServer[]> {
    const { retryDelayMs, maxRounds, stableRounds, sleep } = this.settings;
    return withIdleQuery(
      {
        startupFn: this.startupFn,
        removeDir: this.removeDir,
        claudeExecutable: this.claudeExecutable,
        userMcp: this.userMcp,
      },
      async (query) => {
        let servers: RawMcpServer[] = [];
        let signature = "";
        let stable = 0;
        for (let round = 1; round <= maxRounds; round += 1) {
          const read = await query.mcpServerStatus();
          servers = read.map(rawServerOf);
          const pending = servers.some((server) => server.status === "pending");
          const current = signatureOf(servers);
          stable = !pending && current === signature ? stable + 1 : 1;
          signature = current;
          // Une lecture isolée sans serveur en attente compte pour une ; `stableRounds` identiques concluent.
          if (!pending && stable >= stableRounds) break;
          if (round < maxRounds) await sleep(retryDelayMs);
        }
        return servers;
      },
      signal,
    );
  }
}
