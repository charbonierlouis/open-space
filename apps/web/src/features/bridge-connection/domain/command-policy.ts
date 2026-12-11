import { TOOL_DISCOVERY_PROTOCOL_VERSION } from "@open-space/shared/domain";

/**
 * Commandes qui n'existent qu'à partir d'une version du protocole : le site ne les envoie pas à un
 * bridge dont la version négociée est plus basse (il les refuserait par `error`).
 */
const MIN_VERSION_OF_COMMAND: Readonly<Record<string, number>> = {
  "tools.discover": TOOL_DISCOVERY_PROTOCOL_VERSION,
  "tools.store_secrets": TOOL_DISCOVERY_PROTOCOL_VERSION,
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
