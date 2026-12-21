import { MAX_CLAUDE_DESKTOP_CONNECTORS } from "@open-space/shared/domain";

/** Transport d'un serveur MCP de Claude Desktop ; tout autre est `unsupported`. */
export type DesktopTransport = "stdio" | "http" | "sse" | "unsupported";

/**
 * Serveur MCP déclaré dans la configuration de Claude Desktop, tel que lu (rien n'est encore validé :
 * `command`, `args` et `url` restent de type inconnu, `assessDesktopConnector` les juge). Porte des
 * secrets (`env`, `headers`, arguments) : ne sort jamais tel quel du bridge.
 */
export interface DesktopDeclaration {
  name: string;
  transport: DesktopTransport;
  command: unknown;
  args: unknown;
  env: Record<string, string>;
  url: unknown;
  headers: Record<string, string>;
}

export interface DesktopConfig {
  declarations: DesktopDeclaration[];
  /** Vrai si le fichier déclare plus de `MAX_CLAUDE_DESKTOP_CONNECTORS` serveurs (les suivants sont ignorés). */
  truncated: boolean;
}

export type ParsedDesktopConfig = ({ ok: true } & DesktopConfig) | { ok: false; reason: "invalid" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Ne garde que les valeurs textuelles d'un objet `env` / `headers`. */
function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function transportOf(entry: Record<string, unknown>): DesktopTransport {
  const type = entry.type;
  // Une url non textuelle garde le transport : l'évaluation la refuse en `invalid_url`.
  if (type === "http" || type === "sse") return type;
  if (type === "stdio" || (type === undefined && entry.command !== undefined)) return "stdio";
  return "unsupported";
}

/**
 * Lit le contenu JSON de `claude_desktop_config.json` : `mcpServers` absent donne une liste vide,
 * une forme inattendue donne `invalid`. Une entrée illisible ou d'un autre transport devient une
 * déclaration `unsupported` (elle reste listée, refusée). Au plus `MAX_CLAUDE_DESKTOP_CONNECTORS` entrées.
 */
export function parseDesktopConfig(json: unknown): ParsedDesktopConfig {
  if (!isRecord(json)) return { ok: false, reason: "invalid" };
  const servers = json.mcpServers;
  if (servers === undefined) return { ok: true, declarations: [], truncated: false };
  if (!isRecord(servers)) return { ok: false, reason: "invalid" };
  const entries = Object.entries(servers);
  const declarations = entries
    .slice(0, MAX_CLAUDE_DESKTOP_CONNECTORS)
    .map(([name, raw]): DesktopDeclaration => {
      const entry = isRecord(raw) ? raw : {};
      return {
        name,
        transport: isRecord(raw) ? transportOf(entry) : "unsupported",
        command: entry.command,
        args: entry.args ?? [],
        env: stringRecord(entry.env),
        url: entry.url,
        headers: stringRecord(entry.headers),
      };
    });
  return { ok: true, declarations, truncated: entries.length > MAX_CLAUDE_DESKTOP_CONNECTORS };
}
