import type { BridgeEvent, ToolLinkReport } from "@open-space/shared/contracts";
import {
  agentActionProtocolVersion,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CLAUDE_USAGE_PROTOCOL_VERSION,
  OAUTH_CONNECTION_PROTOCOL_VERSION,
} from "@open-space/shared/domain";

type TaskFailed = Extract<BridgeEvent, { type: "task.failed" }>;

/** `usage_limit` n'existe qu'à partir de la version 14 : un site plus ancien y voit une erreur d'exécution. */
function downgradeFailure(event: TaskFailed): TaskFailed {
  return event.reason === "usage_limit" ? { ...event, reason: "execution_error" } : event;
}

/** `connecting` n'existe qu'à partir de la version 19 : avant, même `message`, statut d'attente d'accord. */
function downgradeReport(report: ToolLinkReport): ToolLinkReport {
  return report.status === "connecting" ? { ...report, status: "awaiting_local_approval" } : report;
}

const hasConnecting = (reports: readonly ToolLinkReport[] | undefined): boolean =>
  reports?.some((report) => report.status === "connecting") === true;

/** Adaptation à une version antérieure à `CLAUDE_USAGE_PROTOCOL_VERSION` (14). */
function adaptForClaudeUsage(event: BridgeEvent): BridgeEvent | null {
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

/** Adaptation à une version antérieure à `OAUTH_CONNECTION_PROTOCOL_VERSION` (19). */
function adaptForOAuthConnection(event: BridgeEvent): BridgeEvent {
  switch (event.type) {
    case "tool.status":
      return event.status === "connecting"
        ? { ...event, status: "awaiting_local_approval" }
        : event;
    case "tools.checked":
      return hasConnecting(event.tools)
        ? { ...event, tools: event.tools.map(downgradeReport) }
        : event;
    case "task.started":
      return hasConnecting(event.unavailableTools)
        ? { ...event, unavailableTools: event.unavailableTools!.map(downgradeReport) }
        : event;
    default:
      return event;
  }
}

/** `not_signed_in` n'existe qu'à partir de la version 25 : avant, `execution_error` avec le même `message`. */
function downgradeNotSignedIn<E extends { reason: string }>(event: E): E {
  return event.reason === "not_signed_in" ? { ...event, reason: "execution_error" } : event;
}

/** Adaptation à une version antérieure à `CLAUDE_LOGIN_PROTOCOL_VERSION` (25). */
function adaptForClaudeLogin(event: BridgeEvent): BridgeEvent {
  switch (event.type) {
    case "task.failed":
    case "ceo.failed":
    case "ceo.chat_failed":
      return downgradeNotSignedIn(event);
    case "bridge.snapshot":
      return event.finished.some((f) => f.type === "task.failed" && f.reason === "not_signed_in")
        ? {
            ...event,
            finished: event.finished.map((f) =>
              f.type === "task.failed" ? downgradeNotSignedIn(f) : f,
            ),
          }
        : event;
    default:
      return event;
  }
}

/**
 * Adapte un événement à la version de protocole négociée par UNE connexion (#15, #191) :
 *  - `claude.usage` n'est envoyé qu'à partir de `CLAUDE_USAGE_PROTOCOL_VERSION` (`null` : rien à
 *    envoyer) et `task.failed` `usage_limit` devient `execution_error` avant (y compris dans le
 *    rejeu de `bridge.snapshot`) ;
 *  - le statut `connecting` n'existe qu'à partir de `OAUTH_CONNECTION_PROTOCOL_VERSION` : avant, il
 *    devient `awaiting_local_approval` avec le même `message` (`tool.status`, `tools.checked`,
 *    `task.started.unavailableTools`). `bridge.snapshot` ne porte aucun statut d'outil.
 *  - `not_signed_in` (#216) n'existe qu'à partir de `CLAUDE_LOGIN_PROTOCOL_VERSION` : avant, c'est
 *    `execution_error` avec le même `message` (`task.failed`, rejeu de `bridge.snapshot`,
 *    `ceo.failed`, `ceo.chat_failed`).
 *  - `agent.action` (#212, #213) n'est envoyé qu'à partir de `agentActionProtocolVersion(action)` : 23,
 *    ou 24 pour une action de workflow ou un `create_task` avec `workflowId` (`null` avant).
 * L'événement d'origine, partagé entre connexions, n'est jamais modifié.
 */
export function adaptForProtocol(event: BridgeEvent, protocolVersion: number): BridgeEvent | null {
  // `agent.action` n'est jamais envoyé à une connexion plus ancienne que la version de son action.
  if (event.type === "agent.action" && protocolVersion < agentActionProtocolVersion(event.action)) {
    return null;
  }
  const current =
    protocolVersion >= CLAUDE_USAGE_PROTOCOL_VERSION ? event : adaptForClaudeUsage(event);
  if (current === null) return null;
  const oauth =
    protocolVersion >= OAUTH_CONNECTION_PROTOCOL_VERSION
      ? current
      : adaptForOAuthConnection(current);
  return protocolVersion >= CLAUDE_LOGIN_PROTOCOL_VERSION ? oauth : adaptForClaudeLogin(oauth);
}
