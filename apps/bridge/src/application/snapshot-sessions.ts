import type { FinishedTaskLog } from "../domain/sessions/finished-task-log";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";

/**
 * Produit l'instantané des sessions pour UNE destination (la connexion qui vient de s'authentifier) :
 * capacité, sessions en cours (une par agent, donc au plus la capacité) et fins récentes, de la
 * plus ancienne à la plus récente. Ne publie jamais au publieur global.
 */
export class SnapshotSessions {
  constructor(
    private readonly pool: SessionPool,
    private readonly finished: FinishedTaskLog,
  ) {}

  execute(to: DomainEventPublisher): void {
    to.publish({
      kind: "SessionsSnapshot",
      capacity: this.pool.capacity,
      running: this.pool.activeSessions().map((session) => ({
        taskId: session.taskId,
        agentId: session.agentId,
        attemptId: session.attemptId,
        activity: session.activity,
        ...(session.activityDetail ? { detail: session.activityDetail } : {}),
      })),
      paused: this.pool
        .pausedSessions()
        .map(({ taskId, agentId, attemptId }) => ({ taskId, agentId, attemptId })),
      finished: this.finished.entries(),
    });
  }
}
