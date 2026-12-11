import { TOOL_PROBE_PROTOCOL_VERSION } from "@open-space/shared/domain";

/**
 * `tools.probe` n'existe que dans une session négociée à partir de la v20 : en dessous, le pair ne la
 * connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsToolProbe(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= TOOL_PROBE_PROTOCOL_VERSION;
}
