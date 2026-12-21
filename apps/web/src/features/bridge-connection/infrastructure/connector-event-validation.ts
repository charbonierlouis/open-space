import type { BridgeEvent } from "@open-space/shared/contracts";
import {
  CLAUDE_CONNECTOR_ADD_FAILURE_REASONS,
  CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS,
  CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REQUEST_ID_PATTERN,
  CLAUDE_CONNECTOR_SCOPES,
  CLAUDE_CONNECTOR_STATUSES,
  CLAUDE_CONNECTOR_TRANSPORTS,
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MAX_CLAUDE_CONNECTORS,
  MAX_TOOL_URL_LENGTH,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  TOOL_CONTROL_CHARACTERS,
  isClaudeConnectorName,
  type ClaudeConnector,
  type ClaudeConnectorScope,
  type ClaudeConnectorStatus,
  type ClaudeConnectorTransport,
} from "@open-space/shared/domain";

// Revalidation des événements des connecteurs Claude Code (#290). Le bridge est de confiance, pas ce
// qui arrive sur la connexion, et les noms viennent de la configuration de l'utilisateur ou de son
// compte claude.ai : tout est NON fiable. Un connecteur fautif est ÉCARTÉ (la liste est marquée
// tronquée), jamais relayé ; chaque connecteur est RECOPIÉ champ par champ, si bien qu'un secret
// glissé dans un champ en trop ne passe pas.

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

/** Marques et enchâssements bidirectionnels : ils permettraient d'afficher un texte trompeur. */
const DIRECTION_CHARACTERS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/** Adresse affichable : http(s), sans identifiant, fragment ni paramètre ou segment nommé comme un secret. */
function cleanUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_TOOL_URL_LENGTH) {
    return undefined;
  }
  if (TOOL_CONTROL_CHARACTERS.test(value) || DIRECTION_CHARACTERS.test(value)) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.hostname === "" || url.username !== "" || url.password !== "" || url.hash !== "") {
    return undefined;
  }
  for (const [name, parameter] of url.searchParams) {
    if (SECRET_PARAMETER_NAME.test(name) || SECRET_IN_COMMAND.test(parameter)) return undefined;
  }
  return value;
}

/** Nom du programme seul : ni chemin, ni argument, ni contrôle, borné. */
function cleanProgram(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  if (value.length > MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH) return undefined;
  if (TOOL_CONTROL_CHARACTERS.test(value) || DIRECTION_CHARACTERS.test(value)) return undefined;
  return /[\s/\\]/.test(value) ? undefined : value;
}

const REMOTE_TRANSPORTS: readonly ClaudeConnectorTransport[] = ["http", "sse"];

/** Un connecteur listé (valeur non fiable) recopié champ par champ, ou `null` s'il est incohérent. */
function sanitizeConnector(value: unknown): ClaudeConnector | null {
  const connector = sanitizeConnectorFields(value);
  if (connector === null || !isObject(value)) return connector;
  // `autoAllowed` (#297, v28) : booléen seulement, absent d'un bridge v27 ; jamais vrai pour un
  // connecteur géré (posé par l'administrateur, jamais autorisé d'office).
  const { autoAllowed } = value;
  if (typeof autoAllowed !== "boolean") return connector;
  return { ...connector, autoAllowed: autoAllowed && connector.scope !== "managed" };
}

function sanitizeConnectorFields(value: unknown): ClaudeConnector | null {
  if (!isObject(value)) return null;
  const { name, scope, status, transport, removable } = value;
  if (!isClaudeConnectorName(name)) return null;
  if (!isOneOf<ClaudeConnectorScope>(scope, CLAUDE_CONNECTOR_SCOPES)) return null;
  if (!isOneOf<ClaudeConnectorStatus>(status, CLAUDE_CONNECTOR_STATUSES)) return null;
  if (!isOneOf<ClaudeConnectorTransport>(transport, CLAUDE_CONNECTOR_TRANSPORTS)) return null;
  // `removable` est lié à la portée : seule la portée `user` se retire depuis Open Space.
  if (removable !== (scope === "user")) return null;
  if (scope === "claudeai") {
    return transport === "claudeai" ? { name, scope, removable: false, transport, status } : null;
  }
  if (transport === "claudeai") return null;
  const base = { name, status };
  if (transport === "stdio") {
    const program = cleanProgram(value.program);
    return scope === "user"
      ? { ...base, scope, removable: true, transport, ...(program && { program }) }
      : { ...base, scope: "managed", removable: false, transport, ...(program && { program }) };
  }
  if (!REMOTE_TRANSPORTS.includes(transport)) return null;
  const url = cleanUrl(value.url);
  const remote = transport as "http" | "sse";
  return scope === "user"
    ? { ...base, scope, removable: true, transport: remote, ...(url && { url }) }
    : { ...base, scope: "managed", removable: false, transport: remote, ...(url && { url }) };
}

type ConnectorsListed = Extract<BridgeEvent, { type: "connectors.listed" }>;

/**
 * `connectors.listed` : l'état est validé STRICTEMENT (sinon `null`, le message est ignoré).
 * `unavailable` ne garde que son état. `ok` : connecteurs fautifs ou en double écartés, liste bornée à
 * `MAX_CLAUDE_CONNECTORS`, et `truncated` passe à `true` dès que quelque chose a été omis.
 */
export function sanitizeConnectorsListed(fields: Record<string, unknown>): ConnectorsListed | null {
  if (fields.state === "unavailable") return { type: "connectors.listed", state: "unavailable" };
  if (fields.state !== "ok") return null;
  const { connectors, truncated } = fields;
  if (!Array.isArray(connectors) || typeof truncated !== "boolean") return null;
  const seen = new Set<string>();
  const kept: ClaudeConnector[] = [];
  let omitted = false;
  for (const candidate of connectors) {
    const connector = sanitizeConnector(candidate);
    if (connector === null || seen.has(connector.name) || kept.length >= MAX_CLAUDE_CONNECTORS) {
      omitted = true;
      continue;
    }
    seen.add(connector.name);
    kept.push(connector);
  }
  return {
    type: "connectors.listed",
    state: "ok",
    connectors: kept,
    truncated: truncated || omitted,
  };
}

const isRequestId = (value: unknown): value is string =>
  typeof value === "string" && CLAUDE_CONNECTOR_REQUEST_ID_PATTERN.test(value);

/**
 * Réponses aux commandes `connector.*` : `requestId` et nom validés strictement (sinon `null`), raison
 * d'échec hors union lue `failed`. Aucun autre champ n'est recopié (jamais la sortie de la CLI).
 */
export function sanitizeConnectorReply(
  type: string,
  fields: Record<string, unknown>,
): BridgeEvent | null {
  const { requestId, name, reason } = fields;
  switch (type) {
    case "connector.added":
    case "connector.removed":
      return isRequestId(requestId) && isClaudeConnectorName(name)
        ? { type, requestId, name }
        : null;
    case "connector.add_failed":
      return isRequestId(requestId)
        ? {
            type,
            requestId,
            reason: isOneOf(reason, CLAUDE_CONNECTOR_ADD_FAILURE_REASONS) ? reason : "failed",
          }
        : null;
    case "connector.remove_failed":
      return isRequestId(requestId)
        ? {
            type,
            requestId,
            reason: isOneOf(reason, CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS) ? reason : "failed",
          }
        : null;
    case "connector.trusted":
      return isClaudeConnectorName(name) && typeof fields.trusted === "boolean"
        ? { type, name, trusted: fields.trusted }
        : null;
    case "connector.trust_failed":
      return isClaudeConnectorName(name)
        ? {
            type,
            name,
            reason: isOneOf(reason, CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS) ? reason : "failed",
          }
        : null;
    case "connector.login_started":
      return isClaudeConnectorName(name) ? { type, name } : null;
    case "connector.login_failed":
      return isClaudeConnectorName(name)
        ? {
            type,
            name,
            reason: isOneOf(reason, CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS) ? reason : "failed",
          }
        : null;
    default:
      return null;
  }
}
