import type { AgentChatFailureReason, Id, TaskUsage } from "@open-space/shared/domain";

// Événements d'une discussion avec un agent (#329), adressés à l'émetteur seul.

export interface AgentChatDelta {
  kind: "AgentChatDelta";
  requestId: Id;
  seq: number;
  text: string;
}

export interface AgentChatDone {
  kind: "AgentChatDone";
  requestId: Id;
  text: string;
  truncated: boolean;
  usage?: TaskUsage;
}

export interface AgentChatFailed {
  kind: "AgentChatFailed";
  requestId: Id;
  reason: AgentChatFailureReason;
  /** Texte du bridge, jamais celui du modèle. */
  message: string;
}

export type AgentChatEvent = AgentChatDelta | AgentChatDone | AgentChatFailed;
