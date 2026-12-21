import {
  CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  CONNECTOR_TRUST_PROTOCOL_VERSION,
} from "@open-space/shared/domain";

/**
 * Les commandes et événements des connecteurs Claude Code (#290) n'existent que dans une session
 * négociée à partir de la v27 : en dessous, le pair ne les connaît pas (même réponse qu'à une
 * commande inconnue).
 */
export function supportsClaudeConnectors(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CLAUDE_CONNECTORS_PROTOCOL_VERSION;
}

/**
 * `connector.trust` et le champ `autoAllowed` (#297) n'existent que dans une session négociée à
 * partir de la v28 : en dessous, le pair ne les connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsConnectorTrust(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CONNECTOR_TRUST_PROTOCOL_VERSION;
}
