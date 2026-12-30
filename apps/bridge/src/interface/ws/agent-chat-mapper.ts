import type { BridgeEvent } from "@open-space/shared/contracts";
import type { AgentChatEvent } from "../../domain/agent-chat/events";

/** Événement d'une discussion avec un agent → événement du protocole, pour l'émetteur seul. */
export function toAgentChatBridgeEvent(event: AgentChatEvent): BridgeEvent {
  switch (event.kind) {
    case "AgentChatDelta":
      return {
        type: "agent.chat_delta",
        requestId: event.requestId,
        seq: event.seq,
        text: event.text,
      };
    case "AgentChatDone":
      return {
        type: "agent.chat_done",
        requestId: event.requestId,
        text: event.text,
        truncated: event.truncated,
        ...(event.usage ? { usage: event.usage } : {}),
      };
    case "AgentChatFailed":
      return {
        type: "agent.chat_failed",
        requestId: event.requestId,
        reason: event.reason,
        message: event.message,
      };
  }
}
