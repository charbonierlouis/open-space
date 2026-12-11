const MAX_SESSION_ID_LENGTH = 256;

/**
 * Identifiant de session MCP (`Mcp-Session-Id`) qu'on peut rendre au serveur : de 1 à 256 caractères
 * ASCII visibles (0x21 à 0x7E), jamais d'espace ni de saut de ligne (un en-tête n'est pas une
 * injection).
 */
export function isSafeSessionId(sessionId: string | undefined): sessionId is string {
  return (
    sessionId !== undefined &&
    sessionId.length >= 1 &&
    sessionId.length <= MAX_SESSION_ID_LENGTH &&
    /^[\x21-\x7e]+$/.test(sessionId)
  );
}
