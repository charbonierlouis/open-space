import { AGENT_ACTIONS_PROTOCOL_VERSION } from "@open-space/shared/domain";

/**
 * `agent.action` et `agent.action_result` n'existent que dans une session négociée à partir de la
 * v23 : en dessous, le pair ne les connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsAgentActions(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= AGENT_ACTIONS_PROTOCOL_VERSION;
}
