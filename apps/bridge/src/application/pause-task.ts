import type { Id, TaskControlRejectionReason } from "@open-space/shared/domain";
import type { TaskControlRejected, TaskPaused } from "../domain/sessions/events";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { AgentActionDesk } from "./agent-action-desk";
import type { BrowserSessions } from "./browser-sessions";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { Scheduler } from "./ports/scheduler";
import type { SessionRuns } from "./session-runs";

/** Délai laissé au moteur pour s'arrêter proprement ; au-delà, son arrêt est forcé. */
export const PAUSE_TIMEOUT_MS = 5_000;

export interface PauseTaskCommand {
  taskId: Id;
  attemptId: Id;
}

/**
 * Met une tâche en cours en pause (#422) : interrompt le moteur, qui garde sa conversation. La pause
 * n'est annoncée (`TaskPaused`) et la place libérée qu'une fois la session réellement arrêtée ; jusque-là
 * tout outil est refusé. Une tâche qui se termine entre-temps est terminée, pas en pause.
 */
export class PauseTask {
  constructor(
    private readonly pool: SessionPool,
    private readonly runs: SessionRuns,
    private readonly desk: PendingPermissionDesk,
    private readonly agentActions: Pick<AgentActionDesk, "cancelAllFor">,
    private readonly browsers: Pick<BrowserSessions, "end">,
    private readonly scheduler: Scheduler,
  ) {}

  /** `null` : demande prise en compte. Sinon, réponse à l'émetteur seul (refus, ou déjà en pause). */
  execute({ taskId, attemptId }: PauseTaskCommand): TaskControlRejected | TaskPaused | null {
    const reject = (reason: TaskControlRejectionReason): TaskControlRejected => ({
      kind: "TaskControlRejected",
      command: "pause",
      taskId,
      attemptId,
      reason,
    });
    const paused = this.pool.findPaused(taskId);
    const session = paused ?? this.pool.findByTask(taskId);
    if (!session) return reject("task_finished");
    if (session.attemptId !== attemptId) return reject("attempt_mismatch");
    if (paused) return { kind: "TaskPaused", taskId, agentId: paused.agentId, attemptId };
    if (!session.requestPause()) return null;

    // Interrompre AVANT d'annuler les demandes : l'agent ne doit pas repartir sur leur refus.
    this.runs.interrupt(session);
    this.desk.cancelAllFor(session);
    this.agentActions.cancelAllFor(session);
    this.browsers.end(session);
    const cancel = this.scheduler.schedule(PAUSE_TIMEOUT_MS, () => this.runs.abort(session));
    void this.runs.settled(session).then(cancel);
    return null;
  }
}
