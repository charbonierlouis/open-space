import type { BridgeEvent } from "@open-space/shared/contracts";
import { CLAUDE_USAGE_PROTOCOL_VERSION } from "@open-space/shared/domain";

type TaskFailed = Extract<BridgeEvent, { type: "task.failed" }>;

/** `usage_limit` n'existe qu'à partir de la version 14 : un site plus ancien y voit une erreur d'exécution. */
function downgradeFailure(event: TaskFailed): TaskFailed {
  return event.reason === "usage_limit" ? { ...event, reason: "execution_error" } : event;
}

/**
 * Adapte un événement à la version de protocole négociée par UNE connexion (#15) : `claude.usage`
 * n'est envoyé qu'à partir de `CLAUDE_USAGE_PROTOCOL_VERSION` (`null` : rien à envoyer) et
 * `task.failed` `usage_limit` devient `execution_error` avant (y compris dans le rejeu de
 * `bridge.snapshot`). L'événement d'origine, partagé entre connexions, n'est jamais modifié.
 */
export function adaptForProtocol(event: BridgeEvent, protocolVersion: number): BridgeEvent | null {
  if (protocolVersion >= CLAUDE_USAGE_PROTOCOL_VERSION) return event;
  switch (event.type) {
    case "claude.usage":
      return null;
    case "task.failed":
      return downgradeFailure(event);
    case "bridge.snapshot":
      return event.finished.some((f) => f.type === "task.failed" && f.reason === "usage_limit")
        ? {
            ...event,
            finished: event.finished.map((f) =>
              f.type === "task.failed" ? downgradeFailure(f) : f,
            ),
          }
        : event;
    default:
      return event;
  }
}
