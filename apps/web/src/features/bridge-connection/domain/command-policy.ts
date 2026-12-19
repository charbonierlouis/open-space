import {
  CEO_CHAT_PROTOCOL_VERSION,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  TOOL_DISCOVERY_PROTOCOL_VERSION,
  TOOL_PROBE_PROTOCOL_VERSION,
} from "@open-space/shared/domain";

/**
 * Commandes qui n'existent qu'à partir d'une version du protocole : le site ne les envoie pas à un
 * bridge dont la version négociée est plus basse (il les refuserait par `error`).
 */
const MIN_VERSION_OF_COMMAND: Readonly<Record<string, number>> = {
  "tools.discover": TOOL_DISCOVERY_PROTOCOL_VERSION,
  "tools.store_secrets": TOOL_DISCOVERY_PROTOCOL_VERSION,
  "ceo.message": CEO_CHAT_PROTOCOL_VERSION,
  "ceo.chat_cancel": CEO_CHAT_PROTOCOL_VERSION,
  "tools.probe": TOOL_PROBE_PROTOCOL_VERSION,
  "claude.login": CLAUDE_LOGIN_PROTOCOL_VERSION,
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
 * La détection d'un serveur MCP par son adresse (#192) n'est possible qu'avec un bridge qui connaît
 * la sonde (v20) ; en dessous, ou sans version négociée, le site ouvre le formulaire « Avancé ».
 */
export function supportsToolProbe(negotiatedVersion: number | null): boolean {
  return (negotiatedVersion ?? 0) >= TOOL_PROBE_PROTOCOL_VERSION;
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
