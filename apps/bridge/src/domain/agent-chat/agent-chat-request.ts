import type {
  AgentChatProfile,
  AgentChatTask,
  AgentChatTurn,
  Id,
  TaskStatus,
} from "@open-space/shared/domain";

/** Demande de discussion validée : un message et tout ce qu'il faut pour y répondre. */
export interface AgentChatRequest {
  requestId: Id;
  agentId: Id;
  agent: AgentChatProfile;
  office: { name: string };
  /** Dossier du bureau demandé par l'app (non confiné). */
  workingDirectory: string;
  tasks: AgentChatTask[];
  history: AgentChatTurn[];
  /** Résumé des messages plus anciens ; vide = aucun. */
  summary: string;
  message: string;
  /** Identifiant de modèle ; vide = modèle par défaut du compte. */
  model: string;
}

const TASK_STATUS_RECORD: Record<TaskStatus, true> = {
  backlog: true,
  todo: true,
  in_progress: true,
  review: true,
  done: true,
};
export const AGENT_CHAT_TASK_STATUSES = Object.keys(TASK_STATUS_RECORD) as readonly TaskStatus[];
