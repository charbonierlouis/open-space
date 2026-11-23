import type { BridgeEvent } from "@open-space/shared/contracts";
import { shortenForLog, summarizeToolInput } from "../../domain/sessions/tool-target";

export { summarizeToolInput };

const short = shortenForLog;

/**
 * Formate un événement en une ligne de log lisible (`[agent-1] tool_use Read src/a.ts`), ou
 * `null` pour les événements trop bavards (heartbeat) ou sans intérêt. Jamais de dump complet.
 */
export function formatEventLog(event: BridgeEvent): string | null {
  switch (event.type) {
    case "agent.status":
      return `[${event.agentId}] status ${event.activity}${event.detail ? ` ${short(event.detail)}` : ""}`;
    case "agent.tool_use":
      return `[${event.agentId}] tool_use ${event.tool} ${summarizeToolInput(event.input)}`.trimEnd();
    case "agent.tool_result":
      return `[${event.agentId}] tool_result ${event.isError ? "erreur " : ""}${short(event.content)}`.trimEnd();
    case "agent.message":
      return `[${event.agentId}] message ${short(event.text)}`;
    case "permission.request":
      return `[${event.agentId}] permission.request ${event.taskId} ${event.tool} : ${short(event.title)}`;
    case "permission.resolved":
      return `[${event.agentId}] permission.resolved ${event.taskId} ${event.outcome}`;
    case "task.started":
      return `[${event.agentId}] task.started ${event.taskId}`;
    case "task.rejected":
      return `[${event.agentId}] task.rejected ${event.taskId} ${event.reason} : ${short(event.message)}`;
    case "task.completed":
      return `[${event.agentId}] task.completed ${event.taskId} (${event.usage.numTurns} tours, ${event.usage.costUsd.toFixed(4)} $)`;
    case "task.failed":
      return `[${event.agentId}] task.failed ${event.taskId} ${event.reason} : ${short(event.message)}`;
    case "error":
      return `[${event.agentId ?? "bridge"}] error ${short(event.message)}`;
    default:
      return null;
  }
}
