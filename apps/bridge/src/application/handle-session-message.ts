import { describeToolUse } from "../domain/sessions/activity";
import { activityChanged } from "../domain/sessions/events";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionMessage } from "../domain/sessions/session-message";
import type { FinishSession } from "./finish-session";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";

/** Traduit un message de la session en événements de domaine (et termine la tâche au résultat final). */
export class HandleSessionMessage {
  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly desk: PendingPermissionDesk,
    private readonly finish: FinishSession,
  ) {}

  execute(session: AgentSession, message: SessionMessage): void {
    const { agentId, taskId } = session;
    switch (message.kind) {
      case "text":
        this.publisher.publish({ kind: "AgentSpoke", agentId, taskId, text: message.text });
        return;
      case "tool_use": {
        const { toolUseId, tool, input } = message;
        this.publisher.publish({ kind: "ToolUsed", agentId, taskId, toolUseId, tool, input });
        // Le moteur peut demander une permission avant que ce message ne soit traité : tant qu'une
        // demande attend, `waiting_permission` ne doit pas être écrasé.
        if (!this.desk.isWaiting(session)) {
          const { activity, detail } = describeToolUse(tool, input);
          this.publisher.publish(activityChanged(session, activity, detail));
        }
        return;
      }
      case "tool_results":
        for (const { toolUseId, isError, content } of message.results) {
          this.publisher.publish({
            kind: "ToolResultReceived",
            agentId,
            taskId,
            toolUseId,
            isError,
            content,
          });
        }
        if (message.results.length > 0 && !this.desk.isWaiting(session)) {
          this.publisher.publish(activityChanged(session, "thinking"));
        }
        return;
      case "completed":
        this.finish.complete(session, message.result, message.usage);
        return;
      case "failed":
        this.finish.fail(session, message.reason, message.message, message.usage);
        return;
    }
  }
}
