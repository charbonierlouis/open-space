import type { Id } from "@open-space/shared/domain";
import { checkTaskMessage } from "../domain/task-message";
import type { LiveSessions } from "./live-sessions";
import type { SessionLink } from "./ports";

export interface TaskMessageInput {
  readonly agentId: Id;
  readonly taskId: Id;
  readonly attemptId: Id;
  /** Identifiant du message : le bridge ne transmet jamais deux fois le même. */
  readonly messageId: Id;
  readonly text: string;
}

/**
 * Cas d'usage (#421) : ajoute une consigne à la tâche en cours d'un agent et la note au journal ;
 * `false` si rien n'est parti (texte invalide ou ordinateur non relié).
 */
export class SendTaskMessage {
  constructor(
    private readonly link: SessionLink,
    private readonly sessions: Pick<LiveSessions, "apply">,
  ) {}

  execute({ agentId, taskId, attemptId, messageId, text }: TaskMessageInput): boolean {
    const checked = checkTaskMessage(text);
    if (checked.kind !== "valid") return false;
    const message = { taskId, messageId, text: checked.text };
    // La réponse du bridge arrive toujours après : l'entrée est notée avant elle.
    const sent = this.link.send({ type: "SendTaskMessage", attemptId, ...message });
    if (sent) this.sessions.apply({ type: "task_message", status: "sending", agentId, ...message });
    return sent;
  }
}
