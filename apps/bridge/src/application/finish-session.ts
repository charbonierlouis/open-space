import type { TaskFailureReason, TaskUsage } from "@open-space/shared/domain";
import type { DomainEvent } from "../domain/events";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";
import { activityChanged } from "../domain/sessions/events";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";

/**
 * Termine une session : libère son slot, annule ses demandes de permission en attente, puis publie
 * les événements finaux. Une seule fois par tâche : les appels suivants sont sans effet.
 */
export class FinishSession {
  constructor(
    private readonly pool: SessionPool,
    private readonly desk: PendingPermissionDesk,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** `false` si la session était déjà terminée (rien n'est publié). */
  execute(session: AgentSession, events: DomainEvent[]): boolean {
    if (!this.pool.finish(session)) return false;
    // Les demandes en attente sont closes AVANT les événements de fin de tâche.
    this.desk.cancelAllFor(session);
    for (const event of events) this.publisher.publish(event);
    return true;
  }

  complete(session: AgentSession, result: string, usage: TaskUsage): void {
    const { agentId, taskId } = session;
    this.execute(session, [
      { kind: "TaskCompleted", taskId, agentId, result, usage },
      activityChanged(session, "done"),
    ]);
  }

  fail(session: AgentSession, reason: TaskFailureReason, message: string, usage?: TaskUsage): void {
    const { agentId, taskId } = session;
    this.execute(session, [
      { kind: "TaskFailed", taskId, agentId, reason, message, ...(usage ? { usage } : {}) },
      activityChanged(session, "error"),
    ]);
  }

  interrupt(session: AgentSession): void {
    const { agentId, taskId } = session;
    this.execute(session, [
      { kind: "TaskFailed", taskId, agentId, reason: "interrupted", message: "tâche interrompue" },
      { kind: "AgentActivityChanged", agentId, activity: "idle" },
    ]);
  }
}
