import { TOOL_DISCOVERY_PROTOCOL_VERSION } from "@open-space/shared/domain";

/**
 * `tools.discover` et `tools.store_secrets` n'existent que dans une session négociée à partir de la
 * v16 : en dessous, le pair ne les connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsToolDiscovery(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= TOOL_DISCOVERY_PROTOCOL_VERSION;
}
