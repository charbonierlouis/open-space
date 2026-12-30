import type { Id, TaskMessageRejectionReason } from "@open-space/shared/domain";
import type {
  TaskMessageRead,
  TaskMessageRejected,
  TaskMessageSent,
} from "../domain/sessions/events";
import type { SessionPool } from "../domain/sessions/session-pool";
import { toAgentText } from "../domain/sessions/task-message";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { SessionRuns } from "./session-runs";

export interface SendTaskMessageCommand {
  taskId: Id;
  attemptId: Id;
  /** Identifiant du message, généré par l'app : un renvoi n'est jamais transmis deux fois. */
  messageId: Id;
  /** Texte de l'utilisateur, déjà borné et rogné par l'interface. */
  text: string;
}

/** Réponse à l'émetteur seul : refus, ou état courant d'un message déjà reçu. */
export type TaskMessageReply = TaskMessageRejected | TaskMessageSent | TaskMessageRead;

/**
 * Ajoute un message de l'utilisateur à la session d'une tâche en cours (#420). Ne touche ni aux droits
 * ni aux demandes d'autorisation : un message ne vaut jamais accord.
 */
export class SendTaskMessage {
  constructor(
    private readonly pool: SessionPool,
    private readonly runs: SessionRuns,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** `null` : transmis, et annoncé à toutes les connexions. */
  execute({ taskId, attemptId, messageId, text }: SendTaskMessageCommand): TaskMessageReply | null {
    const reject = (reason: TaskMessageRejectionReason): TaskMessageRejected => ({
      kind: "TaskMessageRejected",
      taskId,
      attemptId,
      messageId,
      reason,
    });
    const session = this.pool.findByTask(taskId) ?? this.pool.findPaused(taskId);
    if (!session) return reject("task_finished");
    if (session.attemptId !== attemptId) return reject("attempt_mismatch");
    const ids = { taskId, agentId: session.agentId, attemptId, messageId };
    const sent: TaskMessageSent = { kind: "TaskMessageSent", ...ids, text };
    switch (session.messages.accept(messageId, text)) {
      case "duplicate":
        return session.messages.statusOf(messageId) === "read"
          ? { kind: "TaskMessageRead", ...ids }
          : sent;
      case "too_many_pending":
        return reject("too_many_pending");
      case "accepted":
        break;
    }
    // En pause ou en train de s'arrêter (#422) : le message sera transmis à la reprise.
    if (!session.pausing && !this.runs.send(session, messageId, toAgentText(text))) {
      // La session vient de rendre son résultat final : elle ne lira plus rien.
      session.messages.withdraw(messageId);
      return reject("task_finished");
    }
    this.publisher.publish(sent);
    return null;
  }
}
