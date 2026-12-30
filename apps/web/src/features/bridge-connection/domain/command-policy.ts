import {
  CEO_CHAT_PROTOCOL_VERSION,
  CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CONNECTOR_TRUST_PROTOCOL_VERSION,
  TASK_MESSAGE_PROTOCOL_VERSION,
  TASK_PAUSE_PROTOCOL_VERSION,
  TOOL_DISCOVERY_PROTOCOL_VERSION,
} from "@open-space/shared/domain";

/**
 * Commandes qui n'existent qu'à partir d'une version du protocole : le site ne les envoie pas à un
 * bridge dont la version négociée est plus basse (il les refuserait par `error`).
 */
const MIN_VERSION_OF_COMMAND: Readonly<Record<string, number>> = {
  "tools.discover": TOOL_DISCOVERY_PROTOCOL_VERSION,
  "ceo.message": CEO_CHAT_PROTOCOL_VERSION,
  "ceo.chat_cancel": CEO_CHAT_PROTOCOL_VERSION,
  "connectors.list": CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  "connector.add": CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  "connector.login": CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  "connector.remove": CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  "connector.trust": CONNECTOR_TRUST_PROTOCOL_VERSION,
  "connectors.discover_claude_desktop": CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  "connector.import": CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  "claude.login": CLAUDE_LOGIN_PROTOCOL_VERSION,
  "task.message": TASK_MESSAGE_PROTOCOL_VERSION,
  "task.pause": TASK_PAUSE_PROTOCOL_VERSION,
  "task.resume": TASK_PAUSE_PROTOCOL_VERSION,
};

/** La version négociée permet-elle d'envoyer cette commande ? Sans version négociée, seules les commandes de base. */
export function isCommandAllowedAt(type: string, negotiatedVersion: number | null): boolean {
  const minimum = MIN_VERSION_OF_COMMAND[type];
  return minimum === undefined || (negotiatedVersion ?? 0) >= minimum;
}

/** « Importer depuis mon Claude » n'est proposé qu'à un bridge qui connaît la découverte (v16). */
export function supportsToolDiscovery(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= TOOL_DISCOVERY_PROTOCOL_VERSION;
}

/**
 * « Importer depuis mon Claude » n'est proposé que si l'ordinateur est relié ET que la version
 * négociée connaît la découverte : règle pure, appliquée par la composition.
 */
export function isToolDiscoveryAvailable(state: {
  readonly status: string;
  readonly negotiatedProtocolVersion: number | null;
}): boolean {
  return state.status === "connected" && supportsToolDiscovery(state.negotiatedProtocolVersion);
}

/**
 * Les connecteurs de Claude Code (#290) — liste, ajout, connexion, retrait — ne sont proposés qu'à un
 * bridge qui les connaît (v27, atteinte par toute connexion acceptée) ; sans version négociée, rien.
 */
export function supportsClaudeConnectors(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= CLAUDE_CONNECTORS_PROTOCOL_VERSION;
}

/**
 * L'autorisation automatique d'un connecteur (#297) — commande `connector.trust` et champ
 * `autoAllowed` — n'est proposée qu'à un bridge qui la connaît (v28) ; sans version négociée, rien.
 */
export function supportsConnectorTrust(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= CONNECTOR_TRUST_PROTOCOL_VERSION;
}

/** Les connecteurs de Claude Code sont gérables si l'ordinateur est relié ET la version négociée les connaît. */
export function isClaudeConnectorsAvailable(state: {
  readonly status: string;
  readonly negotiatedProtocolVersion: number | null;
}): boolean {
  return state.status === "connected" && supportsClaudeConnectors(state.negotiatedProtocolVersion);
}

/**
 * L'import des connecteurs de Claude Desktop (#359) — commandes `connectors.discover_claude_desktop` et
 * `connector.import` — n'est proposé qu'à un bridge qui les connaît (v29) ; sans version négociée, rien.
 */
export function supportsClaudeDesktopImport(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION;
}

/** Les connecteurs de Claude Desktop sont importables si l'ordinateur est relié ET la version négociée l'autorise. */
export function isClaudeDesktopImportAvailable(state: {
  readonly status: string;
  readonly negotiatedProtocolVersion: number | null;
}): boolean {
  return (
    state.status === "connected" && supportsClaudeDesktopImport(state.negotiatedProtocolVersion)
  );
}

/** La discussion avec le CEO n'est possible qu'avec un bridge qui la connaît (v17). */
export function supportsCeoChat(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= CEO_CHAT_PROTOCOL_VERSION;
}

/**
 * Le CEO est-il joignable pour discuter (#126) : `available` (ordinateur relié, assistant à jour),
 * `offline` (non relié : on peut écrire, l'envoi attend) ou `outdated` (relié mais assistant trop
 * ancien : « mettez à jour l'assistant »).
 */
export function ceoChatAvailability(state: {
  readonly status: string;
  readonly negotiatedProtocolVersion: number | null;
}): "available" | "offline" | "outdated" {
  if (state.status !== "connected") return "offline";
  return supportsCeoChat(state.negotiatedProtocolVersion) ? "available" : "outdated";
}

/**
 * Écrire à un agent en tâche (#421) : `available`, `offline` (ordinateur non relié) ou `outdated`
 * (assistant trop ancien, avant v33).
 */
export function taskMessageAvailability(state: {
  readonly status: string;
  readonly negotiatedProtocolVersion: number | null;
}): "available" | "offline" | "outdated" {
  if (state.status !== "connected") return "offline";
  return isCommandAllowedAt("task.message", state.negotiatedProtocolVersion)
    ? "available"
    : "outdated";
}
