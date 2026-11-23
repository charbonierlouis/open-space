import type { BridgeEvent } from "@open-space/shared/contracts";
import type { DomainEvent } from "../../domain/events";
import { permissionDetail, permissionTitleOf } from "../../permission-text";
import { truncate, truncateDeep } from "../../truncate";

/**
 * Traduit un événement de domaine en `BridgeEvent` (DTO du protocole). C'est ici, et seulement ici,
 * que s'appliquent les limites de transport : troncature des textes, drapeaux `truncated`, titre et
 * détail (neutralisés) des demandes de permission.
 */
export function toBridgeEvent(event: DomainEvent): BridgeEvent {
  switch (event.kind) {
    case "TaskStarted":
      return { type: "task.started", taskId: event.taskId, agentId: event.agentId };
    case "TaskRejected":
      return {
        type: "task.rejected",
        taskId: event.taskId,
        agentId: event.agentId,
        reason: event.reason,
        message: event.message,
      };
    case "TaskCompleted": {
      const result = truncate(event.result);
      return {
        type: "task.completed",
        taskId: event.taskId,
        agentId: event.agentId,
        result: result.value,
        truncated: result.truncated,
        usage: event.usage,
      };
    }
    case "TaskFailed":
      return {
        type: "task.failed",
        taskId: event.taskId,
        agentId: event.agentId,
        reason: event.reason,
        message: truncate(event.message).value,
        ...(event.usage ? { usage: event.usage } : {}),
      };
    case "AgentActivityChanged": {
      const detail = event.waitingFor
        ? permissionTitleOf(event.waitingFor.tool, event.waitingFor.input).value
        : event.detail;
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
    case "InterruptRejected":
      return {
        type: "error",
        message: `l'agent ${event.agentId} n'a aucune tâche en cours`,
        agentId: event.agentId,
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
  }
}
