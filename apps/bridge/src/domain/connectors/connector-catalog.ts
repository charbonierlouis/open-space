import {
  CLAUDE_CONNECTOR_SCOPES,
  isClaudeConnectorName,
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MAX_CLAUDE_CONNECTORS,
  type ClaudeConnector,
  type ClaudeConnectorStatus,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";
import { isReservedMcpServerName } from "./mcp-server-name";
import { connectorScopeOf } from "./mcp-server-source";
import { cleanDiscoveredUrl } from "./url-cleaning";

/**
 * Serveur MCP tel que le rapporte le binaire Claude (`mcpServerStatus()` du SDK), réduit à ce dont
 * le bridge a besoin. Valeurs NON fiables : la configuration d'un utilisateur, un nom, une adresse.
 * `command` et `url` ne servent qu'à calculer ce qui sera montré (nom du programme, adresse
 * nettoyée) ; ils ne sortent jamais tels quels.
 */
export interface RawMcpServer {
  name: string;
  /** `connected`, `failed`, `needs-auth`, `pending`, `disabled` (ou une valeur inconnue). */
  status: string;
  /** Provenance de la définition : `user`, `claudeai`, `managed`, `project`, `plugin`, `sdk`… */
  source?: string | undefined;
  /** `type` de la configuration : `stdio` (ou absent), `http`, `sse`, `claudeai-proxy`, `ws`… */
  transport?: string | undefined;
  command?: string | undefined;
  url?: string | undefined;
  /** Empreinte de la configuration (hachée, sans secret, #296) ; sert à l'autorisation automatique. */
  fingerprint?: string | undefined;
}

export interface ConnectorList {
  connectors: ClaudeConnector[];
  truncated: boolean;
}

const KNOWN_STATUSES = ["connected", "failed", "pending", "disabled"] as const;

/** `needs-auth` → `needs_auth` ; un état inconnu (CLI plus récente) est lu `pending`, jamais une panne. */
export function connectorStatusOf(status: string): ClaudeConnectorStatus {
  if (status === "needs-auth") return "needs_auth";
  return (KNOWN_STATUSES as readonly string[]).includes(status)
    ? (status as ClaudeConnectorStatus)
    : "pending";
}

/**
 * Nom du programme seul : premier mot s'il n'a pas de séparateur de chemin (commande suivie de ses
 * arguments), sinon dernier segment du chemin ; neutralisé et borné, `undefined` si vide.
 */
function programOf(command: string | undefined): string | undefined {
  if (command === undefined) return undefined;
  const trimmed = command.trim();
  const firstWord = trimmed.split(/\s/)[0] ?? "";
  const named = /[\\/]/.test(firstWord) ? (trimmed.split(/[\\/]/).pop() ?? "") : firstWord;
  const program = named.split(/\s/)[0] ?? "";
  if (program === "") return undefined;
  const text = neutralizeControlCharacters(program);
  return text.length > MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH
    ? text.slice(0, MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH)
    : text;
}

/**
 * Connecteur Claude Code d'un serveur du SDK (D1), ou `undefined` s'il n'est pas listé : source hors
 * `user` / `claudeai` / `managed` / `enterprise`, transport inconnu (`ws`…), nom invalide ou réservé
 * aux serveurs internes. La portée vient de `source`, jamais du nom.
 */
export function connectorOf(raw: RawMcpServer): ClaudeConnector | undefined {
  const scope = connectorScopeOf(raw.source);
  if (scope === undefined) return undefined;
  if (!isClaudeConnectorName(raw.name) || isReservedMcpServerName(raw.name)) return undefined;
  const base = { name: raw.name, status: connectorStatusOf(raw.status) };
  if (scope === "claudeai") {
    return { ...base, scope, removable: false, transport: "claudeai" };
  }
  const removable = scope === "user";
  const make = <T extends object>(endpoint: T) =>
    ({ ...base, scope, removable, ...endpoint }) as unknown as ClaudeConnector;
  if (raw.transport === undefined || raw.transport === "stdio") {
    const program = programOf(raw.command);
    return make({ transport: "stdio", ...(program === undefined ? {} : { program }) });
  }
  if (raw.transport === "http" || raw.transport === "sse") {
    const cleaned = raw.url === undefined ? undefined : cleanDiscoveredUrl(raw.url);
    return make({
      transport: raw.transport,
      ...(cleaned?.ok ? { url: cleaned.url } : {}),
    });
  }
  return undefined;
}

/**
 * Liste des connecteurs à montrer : serveurs listables, noms uniques (le premier gagne), triés par
 * portée (`CLAUDE_CONNECTOR_SCOPES`) puis par nom, au plus `MAX_CLAUDE_CONNECTORS`.
 */
export function buildConnectorList(servers: readonly RawMcpServer[]): ConnectorList {
  const seen = new Set<string>();
  const connectors: ClaudeConnector[] = [];
  for (const server of servers) {
    const connector = connectorOf(server);
    if (connector === undefined || seen.has(connector.name)) continue;
    seen.add(connector.name);
    connectors.push(connector);
  }
  const rank = (connector: ClaudeConnector) => CLAUDE_CONNECTOR_SCOPES.indexOf(connector.scope);
  connectors.sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    connectors: connectors.slice(0, MAX_CLAUDE_CONNECTORS),
    truncated: connectors.length > MAX_CLAUDE_CONNECTORS,
  };
}
