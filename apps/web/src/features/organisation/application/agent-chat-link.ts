import type { AgentChatFailureReason } from "@open-space/shared/domain";
import type { AgentChatRequest } from "../domain/agent-chat";

export type { AgentChatRequest };

export type AgentChatNotice =
  | {
      readonly type: "delta";
      readonly requestId: string;
      readonly seq: number;
      readonly text: string;
    }
  | {
      readonly type: "done";
      readonly requestId: string;
      readonly text: string;
      readonly truncated: boolean;
    }
  | {
      readonly type: "failed";
      readonly requestId: string;
      readonly reason: AgentChatFailureReason;
    }
  | { readonly type: "unlinked" };

/** Port : le lien vers la discussion avec un agent (le bridge, derrière une couche anti-corruption). */
export interface AgentChatLink {
  subscribe(listener: (notice: AgentChatNotice) => void): () => void;
  /** `false` si l'ordinateur n'est pas relié (rien n'est parti). */
  send(request: AgentChatRequest): boolean;
  cancel(requestId: string): boolean;
}
