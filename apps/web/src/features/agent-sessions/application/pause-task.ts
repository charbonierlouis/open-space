import type { Id } from "@open-space/shared/domain";
import type { LiveSessions } from "./live-sessions";
import type { SessionLink } from "./ports";

/**
 * Cas d'usage (#423) : demande la mise en pause d'une tâche en cours. Elle n'est en pause qu'à l'annonce
 * de l'ordinateur ; `false` s'il n'est pas relié (rien n'est parti).
 */
export class PauseTask {
  constructor(
    private readonly link: SessionLink,
    private readonly sessions: Pick<LiveSessions, "apply">,
  ) {}

  execute({ taskId, attemptId }: { readonly taskId: Id; readonly attemptId: Id }): boolean {
    const sent = this.link.send({ type: "PauseTask", taskId, attemptId });
    if (sent) this.sessions.apply({ type: "task_control_requested", command: "pause", taskId });
    return sent;
  }
}
