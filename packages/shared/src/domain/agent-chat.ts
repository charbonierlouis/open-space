import type { TaskStatus } from "./organisation";

// Discussion avec un agent, hors de toute tâche (#329). Bornes en `String.length`.

/** Message de l'utilisateur, après rognage. */
export const MAX_AGENT_CHAT_MESSAGE_LENGTH = 2_000;
/** Réponse complète de l'agent ; au-delà, elle est coupée. */
export const MAX_AGENT_CHAT_REPLY_LENGTH = 3_000;
/** Morceau de réponse (`agent.chat_delta.text`). */
export const MAX_AGENT_CHAT_DELTA_LENGTH = 1_000;
/** Message de l'historique : une réponse entière doit pouvoir être rappelée. */
export const MAX_AGENT_CHAT_TURN_LENGTH = MAX_AGENT_CHAT_REPLY_LENGTH;
export const MAX_AGENT_CHAT_HISTORY_MESSAGES = 12;
export const MAX_AGENT_CHAT_SUMMARY_LENGTH = 2_000;
export const MAX_AGENT_CHAT_TASKS = 20;
export const MAX_AGENT_CHAT_TASK_RESULT_LENGTH = 1_000;
/** Nom, rôle de l'agent et nom du bureau. */
export const MAX_AGENT_CHAT_LABEL_LENGTH = 200;
export const MAX_AGENT_CHAT_INSTRUCTIONS_LENGTH = 20_000;
/** Taille maximale de la commande `agent.chat` en octets UTF-8. */
export const MAX_AGENT_CHAT_COMMAND_BYTES = 768 * 1024;
/** Au-delà, la réponse est arrêtée. */
export const AGENT_CHAT_TIMEOUT_MS = 120_000;

export type AgentChatAuthor = "user" | "agent";

export interface AgentChatTurn {
  author: AgentChatAuthor;
  text: string;
}

/** Tâche de l'agent qui discute (les siennes seulement), résultat borné. */
export interface AgentChatTask {
  title: string;
  status: TaskStatus;
  result?: string;
}

/** Ce que l'agent sait de lui-même. */
export interface AgentChatProfile {
  name: string;
  role: string;
  instructions: string;
}

/** Raison d'un échec de réponse (`agent.chat_failed`). */
export type AgentChatFailureReason =
  | "invalid_request"
  /** Cet agent répond déjà à un message. */
  | "agent_busy"
  /** Trop de discussions d'agents en même temps sur ce bridge. */
  | "chat_limit"
  /** Le dossier du bureau est absent ou interdit. */
  | "project_unavailable"
  | "timeout"
  | "usage_limit"
  | "not_signed_in"
  | "execution_error"
  | "cancelled";
