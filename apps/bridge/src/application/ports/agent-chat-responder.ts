import type { TaskUsage } from "@open-space/shared/domain";
import type { AgentChatRequest } from "../../domain/agent-chat/agent-chat-request";
import type { AgentChatGuard } from "../guard-agent-chat-tool";

/** Demande prête à exécuter : le dossier du bureau est résolu et confiné. */
export interface AgentChatSession extends AgentChatRequest {
  cwd: string;
}

/** Ce que la session rapporte au cas d'usage, et la garde qu'elle doit appliquer. */
export interface AgentChatHooks extends AgentChatGuard {
  /** Texte brut du modèle. */
  onText(text: string): void;
}

export interface AgentChatOutcome {
  usage?: TaskUsage;
  /** Nombre de tours maximum atteint : le texte déjà produit est rendu coupé. */
  truncated?: boolean;
}

export class AgentChatUsageLimitError extends Error {
  constructor() {
    super("limite d'utilisation de Claude atteinte");
    this.name = "AgentChatUsageLimitError";
  }
}

/** Fait répondre un agent dans une session en lecture seule ; `signal` l'arrête. */
export interface AgentChatResponder {
  respond(
    session: AgentChatSession,
    hooks: AgentChatHooks,
    signal: AbortSignal,
  ): Promise<AgentChatOutcome>;
}
