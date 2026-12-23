/**
 * Shared kernel — question d'un agent à l'utilisateur (#326). Bloqué, l'agent appelle `ask_user` :
 * sa tentative se termine et la tâche attend une réponse, au lieu d'un résultat deviné.
 */

/** Serveur MCP en processus du bridge qui fournit l'outil `ask_user`. */
export const QUESTION_MCP_SERVER_NAME = "open_space_questions";

/** Nom de l'outil de question, dans `QUESTION_MCP_SERVER_NAME`. */
export const ASK_USER_TOOL = "ask_user";

/**
 * Longueur maximale (en `String.length`) d'une question. Au-delà, l'appel est REFUSÉ avec un message
 * à l'agent, qui reformule : une question coupée pourrait changer de sens.
 */
export const MAX_AGENT_QUESTION_LENGTH = 1000;
