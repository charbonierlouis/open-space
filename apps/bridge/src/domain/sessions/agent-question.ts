import {
  AGENT_QUESTIONS_PROTOCOL_VERSION,
  ASK_USER_TOOL,
  MAX_AGENT_QUESTION_LENGTH,
  QUESTION_MCP_SERVER_NAME,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";

/** Nom complet (préfixé par le moteur) de l'outil de question, vu par la garde. */
export const ASK_USER_TOOL_NAME = `mcp__${QUESTION_MCP_SERVER_NAME}__${ASK_USER_TOOL}`;

/**
 * Consigne ajoutée au prompt système quand l'outil est offert : sans elle, un agent bloqué devine ou
 * termine sa tâche sur une question à laquelle personne ne répond.
 */
export const ASK_USER_INSTRUCTIONS = `Si une information que seul l'utilisateur possède te manque et que deviner risquerait de produire un travail à refaire, appelle l'outil « ${ASK_USER_TOOL} » avec une question précise. Cet appel arrête ta session : la tâche reprendra plus tard, dans une nouvelle session, avec la réponse. Enregistre donc d'abord dans les fichiers le travail déjà fait, pose une seule question qui se comprend sans contexte, et n'utilise pas cet outil pour ce que tu peux vérifier ou décider toi-même.`;

/** Réponse à l'outil de question : acceptée (la session se termine), ou refusée avec un message. */
export type QuestionAsking = { accepted: true } | { accepted: false; message: string };

export type AgentQuestionValidation =
  | { ok: true; question: string }
  /** `message` : texte du bridge pour l'agent, qui ne reprend jamais son texte. */
  | { ok: false; message: string };

const refuse = (message: string): AgentQuestionValidation => ({ ok: false, message });

/** La connexion négociée connaît `task.question` : sinon l'outil n'est pas offert à la session. */
export function supportsAgentQuestions(negotiatedProtocolVersion: number): boolean {
  return negotiatedProtocolVersion >= AGENT_QUESTIONS_PROTOCOL_VERSION;
}

/**
 * Valide l'entrée (non fiable) de `ask_user`. Question : rognée, `\r\n` → `\n`, autres caractères de
 * contrôle et de direction neutralisés, non vide, au plus `MAX_AGENT_QUESTION_LENGTH` caractères APRÈS
 * neutralisation, jamais tronquée.
 */
export function validateAgentQuestion(raw: unknown): AgentQuestionValidation {
  const question =
    typeof raw === "object" && raw !== null ? (raw as { question?: unknown }).question : undefined;
  if (typeof question !== "string") {
    return refuse("Entrée invalide : « question » (texte) est requis.");
  }
  const text = neutralizeControlCharacters(question.replace(/\r\n/g, "\n").trim(), {
    keepNewlines: true,
  });
  if (text === "") return refuse("La question est vide : écris ce que tu veux demander.");
  if (text.length > MAX_AGENT_QUESTION_LENGTH) {
    return refuse(
      `La question dépasse ${MAX_AGENT_QUESTION_LENGTH} caractères : raccourcis-la puis rappelle l'outil.`,
    );
  }
  return { ok: true, question: text };
}
