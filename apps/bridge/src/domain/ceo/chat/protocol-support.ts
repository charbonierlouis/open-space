import { CEO_CHAT_PROTOCOL_VERSION } from "@open-space/shared/domain";

/**
 * `ceo.message` et `ceo.chat_cancel` n'existent que dans une session négociée à partir de la v17 :
 * en dessous, le pair ne les connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsCeoChat(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CEO_CHAT_PROTOCOL_VERSION;
}
