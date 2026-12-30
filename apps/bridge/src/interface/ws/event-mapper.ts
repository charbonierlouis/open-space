import {
  MAX_ACTIVITY_DETAIL_LENGTH,
  MAX_BROWSER_ACTION_MESSAGE_LENGTH,
  MAX_BROWSER_ACTION_TARGET_LENGTH,
  MAX_BROWSER_URL_LENGTH,
  type BridgeEvent,
  type ToolLinkReport as BridgeToolLinkReport,
} from "@open-space/shared/contracts";
import type { DomainEvent } from "../../domain/events";
import type { ToolLinkReport } from "../../domain/tools/link-status";
import { neutralizeControlCharacters } from "../../domain/text/neutralize";
import { permissionDetail, permissionTitleOf } from "./permission-text";
import { truncate, truncateDeep } from "./truncate";

/**
 * Traduit un événement de domaine en `BridgeEvent` (DTO du protocole). C'est ici, et seulement ici,
 * que s'appliquent les limites de transport : troncature des textes, drapeaux `truncated`, titre et
 * détail (neutralisés) des demandes de permission.
 */
/** Détail d'activité coupé à `MAX_ACTIVITY_DETAIL_LENGTH` (indicatif : pas de drapeau `truncated`). */
function shortDetail(detail: string | undefined): string | undefined {
  return detail === undefined ? undefined : truncate(detail, MAX_ACTIVITY_DETAIL_LENGTH).value;
}

/** `ToolLinkReport` du protocole, recopié champ par champ (le message est déjà borné et neutralisé). */
function toLinkReport(report: ToolLinkReport): BridgeToolLinkReport {
  return {
    toolId: report.toolId,
    status: report.status,
    ...(report.message === undefined ? {} : { message: report.message }),
  };
}

/** Texte venu de la page ou du navigateur : neutralisé puis coupé à la limite du protocole. */
const safeText = (text: string, max: number): string =>
  truncate(neutralizeControlCharacters(text), max).value;

export function toBridgeEvent(event: DomainEvent): BridgeEvent {
  switch (event.kind) {
    case "SessionsSnapshot":
      return {
        type: "bridge.snapshot",
        capacity: event.capacity,
        running: event.running.map((session) => {
          const detail = shortDetail(session.detail);
          return {
            taskId: session.taskId,
            agentId: session.agentId,
            attemptId: session.attemptId,
            activity: session.activity,
            ...(detail ? { detail } : {}),
          };
        }),
        ...(event.paused.length > 0
          ? {
              paused: event.paused.map(({ taskId, agentId, attemptId }) => ({
                taskId,
                agentId,
                attemptId,
              })),
            }
          : {}),
        finished: event.finished.map((finished) => {
          const mapped = toBridgeEvent(finished);
          // Les fins sont des événements de tâche : le mapper ne renvoie que ces trois types.
          if (
            mapped.type !== "task.completed" &&
            mapped.type !== "task.failed" &&
            mapped.type !== "task.question"
          ) {
            throw new Error(`fin de tâche inattendue : ${mapped.type}`);
          }
          return mapped;
        }),
      };
    case "TaskStarted":
      return {
        type: "task.started",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        ...(event.unavailableTools && event.unavailableTools.length > 0
          ? { unavailableTools: event.unavailableTools.map(toLinkReport) }
          : {}),
      };
    case "TaskRejected":
      return {
        type: "task.rejected",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        reason: event.reason,
        message: event.message,
      };
    case "TaskCompleted": {
      const result = truncate(event.result);
      return {
        type: "task.completed",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        result: result.value,
        truncated: result.truncated,
        usage: event.usage,
        ...(event.verdict ? { verdict: event.verdict } : {}),
        ...(event.deliverables ? { deliverables: event.deliverables.map((d) => ({ ...d })) } : {}),
        ...(event.deliverablesTruncated ? { deliverablesTruncated: true } : {}),
      };
    }
    case "DeliverableChunkSent":
      return {
        type: "deliverable.chunk",
        requestId: event.requestId,
        seq: event.seq,
        total: event.total,
        bytes: event.bytes,
        data: event.data,
      };
    case "DeliverableAccessFailed":
      return {
        type: "deliverable.failed",
        requestId: event.requestId,
        reason: event.reason,
        ...(event.bytes === undefined ? {} : { bytes: event.bytes }),
        ...(event.module === undefined ? {} : { module: event.module }),
        ...(event.message === undefined ? {} : { message: event.message }),
      };
    case "DeliverableRevealed":
      return { type: "deliverable.revealed", requestId: event.requestId };
    case "TaskFailed":
      return {
        type: "task.failed",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        reason: event.reason,
        message: truncate(event.message).value,
        ...(event.usage ? { usage: event.usage } : {}),
      };
    case "TaskQuestionAsked":
      return {
        type: "task.question",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        // Déjà bornée et neutralisée par le domaine : jamais coupée ici.
        question: event.question,
      };
    case "AgentActivityChanged": {
      const detail = event.waitingFor
        ? permissionTitleOf(event.waitingFor.tool, event.waitingFor.input).value
        : shortDetail(event.detail);
      return {
        type: "agent.status",
        agentId: event.agentId,
        activity: event.activity,
        ...(detail ? { detail } : {}),
        ...(event.taskId ? { taskId: event.taskId } : {}),
      };
    }
    case "AgentSpoke": {
      const text = truncate(event.text);
      return {
        type: "agent.message",
        agentId: event.agentId,
        taskId: event.taskId,
        text: text.value,
        truncated: text.truncated,
      };
    }
    case "ToolUsed": {
      const input = truncateDeep(event.input);
      return {
        type: "agent.tool_use",
        agentId: event.agentId,
        taskId: event.taskId,
        toolUseId: event.toolUseId,
        tool: event.tool,
        input: input.value,
        truncated: input.truncated,
      };
    }
    case "ToolResultReceived": {
      const content = truncate(event.content);
      return {
        type: "agent.tool_result",
        agentId: event.agentId,
        taskId: event.taskId,
        toolUseId: event.toolUseId,
        isError: event.isError,
        content: content.value,
        truncated: content.truncated,
      };
    }
    case "TaskPaused":
      return {
        type: "task.paused",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
      };
    case "TaskResumed":
      return {
        type: "task.resumed",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        ...(event.unavailableTools && event.unavailableTools.length > 0
          ? { unavailableTools: event.unavailableTools.map(toLinkReport) }
          : {}),
      };
    case "TaskControlRejected":
      return {
        type: "task.control_rejected",
        command: event.command,
        taskId: event.taskId,
        attemptId: event.attemptId,
        reason: event.reason,
      };
    // Champ par champ : `kind` ne quitte pas le bridge.
    case "TaskMessageSent":
      return {
        type: "task.message_status",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        messageId: event.messageId,
        status: "sent",
        text: event.text,
      };
    case "TaskMessageRead":
      return {
        type: "task.message_status",
        taskId: event.taskId,
        agentId: event.agentId,
        attemptId: event.attemptId,
        messageId: event.messageId,
        status: "read",
      };
    case "TaskMessageRejected":
      return {
        type: "task.message_status",
        taskId: event.taskId,
        attemptId: event.attemptId,
        messageId: event.messageId,
        status: "rejected",
        reason: event.reason,
      };
    case "InterruptRejected":
      return {
        type: "error",
        message: `l'agent ${event.agentId} n'a aucune tâche en cours`,
        agentId: event.agentId,
      };
    case "AgentActionRequested":
      return {
        type: "agent.action",
        requestId: event.requestId,
        taskId: event.taskId,
        attemptId: event.attemptId,
        agentId: event.agentId,
        action: event.action,
      };
    case "PermissionRequested": {
      const title = permissionTitleOf(event.tool, event.input);
      const detail = permissionDetail(event.tool, event.input, event.decisionReason);
      const input = truncateDeep(event.input);
      return {
        type: "permission.request",
        requestId: event.requestId,
        agentId: event.agentId,
        taskId: event.taskId,
        toolUseId: event.toolUseId,
        tool: event.tool,
        title: title.value,
        ...(detail ? { detail: detail.value } : {}),
        input: input.value,
        truncated: input.truncated || title.truncated || (detail?.truncated ?? false),
        expiresAt: event.expiresAt,
      };
    }
    case "PermissionResolved":
      return {
        type: "permission.resolved",
        requestId: event.requestId,
        agentId: event.agentId,
        taskId: event.taskId,
        outcome: event.outcome,
      };
    case "ToolStatusChanged":
      return { type: "tool.status", ...toLinkReport(event.report) };
    case "ConnectorsListed":
      return event.listing.state === "ok"
        ? {
            type: "connectors.listed",
            state: "ok",
            connectors: event.listing.connectors,
            truncated: event.listing.truncated,
          }
        : { type: "connectors.listed", state: "unavailable" };
    case "BrowserActionRecorded": {
      // Champ par champ : rien d'autre que le journal (jamais une valeur saisie) n'atteint le protocole.
      const { entry } = event;
      return {
        type: "browser.action",
        agentId: event.agentId,
        taskId: event.taskId,
        actionId: entry.actionId,
        kind: entry.kind,
        ...(entry.target === undefined
          ? {}
          : { target: safeText(entry.target, MAX_BROWSER_ACTION_TARGET_LENGTH) }),
        url: truncate(entry.url, MAX_BROWSER_URL_LENGTH).value,
        outcome: entry.outcome,
        ...(entry.sensitive === undefined ? {} : { sensitive: entry.sensitive }),
        ...(entry.typedLength === undefined ? {} : { typedLength: entry.typedLength }),
        ...(entry.requestId === undefined ? {} : { requestId: entry.requestId }),
        ...(entry.message === undefined
          ? {}
          : { message: safeText(entry.message, MAX_BROWSER_ACTION_MESSAGE_LENGTH) }),
        timestamp: entry.timestamp,
      };
    }
    case "BrowserStateChanged":
      return {
        type: "browser.state",
        agentId: event.agentId,
        ...(event.taskId === undefined ? {} : { taskId: event.taskId }),
        state: event.state,
        ...(event.url === undefined
          ? {}
          : { url: truncate(event.url, MAX_BROWSER_URL_LENGTH).value }),
        ...(event.message === undefined
          ? {}
          : { message: safeText(event.message, MAX_BROWSER_ACTION_MESSAGE_LENGTH) }),
      };
    case "ClaudeUsageChanged":
      return { type: "claude.usage", usage: event.usage };
    case "CeoThinking":
      return { type: "ceo.thinking", requestId: event.requestId, taskId: event.taskId };
    case "CeoDecided":
      return {
        type: "ceo.decided",
        requestId: event.requestId,
        taskId: event.taskId,
        decision: event.decision,
        ...(event.usage ? { usage: event.usage } : {}),
      };
    case "CeoFailed":
      return {
        type: "ceo.failed",
        requestId: event.requestId,
        taskId: event.taskId,
        reason: event.reason,
        message: truncate(event.message).value,
      };
  }
}
