import type { BridgeEvent } from "@open-space/shared/contracts";
import type { CeoChatEvent } from "../../domain/ceo/chat/events";

/** Événement de la discussion avec le CEO (#126) → événement du protocole, pour l'émetteur seul. */
export function toCeoChatBridgeEvent(event: CeoChatEvent): BridgeEvent {
  switch (event.kind) {
    case "CeoChatDelta":
      return { type: "ceo.delta", requestId: event.requestId, seq: event.seq, text: event.text };
    case "CeoChatProposed":
      return { type: "ceo.proposal", requestId: event.requestId, proposal: event.proposal };
    case "CeoChatDone":
      return {
        type: "ceo.done",
        requestId: event.requestId,
        text: event.text,
        truncated: event.truncated,
        ...(event.proposal ? { proposal: event.proposal } : {}),
        ...(event.usage ? { usage: event.usage } : {}),
      };
    case "CeoChatFailed":
      return {
        type: "ceo.chat_failed",
        requestId: event.requestId,
        reason: event.reason,
        message: event.message,
      };
  }
}
