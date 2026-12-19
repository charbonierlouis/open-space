import { CLAUDE_LOGIN_PROTOCOL_VERSION } from "@open-space/shared/domain";

/**
 * `claude.login` n'existe que dans une session négociée à partir de la v25 : en dessous, le pair ne
 * la connaît pas (même réponse qu'à une commande inconnue).
 */
export function supportsClaudeLogin(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= CLAUDE_LOGIN_PROTOCOL_VERSION;
}
