import type { Id, TaskFailureReason, TaskUsage } from "@open-space/shared/domain";
import type { DomainEvent } from "../domain/events";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { FinishedTaskLog } from "../domain/sessions/finished-task-log";
import type { SessionPool } from "../domain/sessions/session-pool";
import { activityChanged } from "../domain/sessions/events";
import type { BrowserSessions } from "./browser-sessions";
import type { AgentActionDesk } from "./agent-action-desk";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import { parseProjectFilePath } from "../domain/workspace/project-file-path";
import type { ClaudeAuthHealth } from "./ports/claude-auth-health";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveProjectFile } from "./resolve-project-file";

/**
 * Termine une session : libère son slot, annule ses demandes de permission en attente, puis publie
 * les événements finaux. Une seule fois par tâche : les appels suivants sont sans effet.
 */
export class FinishSession {
  constructor(
    private readonly pool: SessionPool,
    private readonly desk: PendingPermissionDesk,
    private readonly publisher: DomainEventPublisher,
    private readonly log: FinishedTaskLog,
    /** Navigateur piloté (#120) : fermé avec la session. */
    private readonly browsers?: Pick<BrowserSessions, "end">,
    /** Disque : mesure des livrables à la fin de la tâche (#124). */
    private readonly fs?: WorkspaceFileSystem,
    /** Actions d'organisation (#212) : la demande en attente de la session est annulée. */
    private readonly agentActions?: Pick<AgentActionDesk, "cancelAllFor">,
    /** Authentification refusée retenue (#216) : alimentée par les fins de tâche. */
    private readonly authHealth?: ClaudeAuthHealth,
  ) {}

  /** `false` si la session était déjà terminée (rien n'est publié). */
  execute(session: AgentSession, events: DomainEvent[]): boolean {
    if (!this.pool.finish(session)) return false;
    // Les demandes en attente sont closes AVANT les événements de fin de tâche.
    this.desk.cancelAllFor(session);
    this.agentActions?.cancelAllFor(session);
    // Navigateur de l'agent : contexte détruit, état `idle` annoncé.
    this.browsers?.end(session);
    this.publishEnd(events);
    return true;
  }

  private publishEnd(events: DomainEvent[]): void {
    for (const event of events) {
      // Journal des fins : rejouées à une connexion tardive (`bridge.snapshot`).
      if (
        event.kind === "TaskCompleted" ||
        event.kind === "TaskFailed" ||
        event.kind === "TaskQuestionAsked"
      ) {
        this.log.record(event);
      }
      this.publisher.publish(event);
    }
  }

  /** La session, réellement arrêtée, passe en pause (#422) : ni fin ni échec, l'agent reste pris. */
  pause(session: AgentSession): void {
    if (!this.pool.pause(session)) return;
    const { taskId, agentId, attemptId } = session;
    this.publisher.publish({ kind: "TaskPaused", taskId, agentId, attemptId });
    this.publisher.publish(activityChanged(session, "idle"));
  }

  /** Abandonne la tâche en pause d'un agent (#422). `false` s'il n'en a pas. */
  abandonPaused(agentId: Id): boolean {
    const session = this.pool.abandonPaused(agentId);
    if (!session) return false;
    this.publishEnd(this.interruption(session));
    return true;
  }

  complete(session: AgentSession, result: string, usage: TaskUsage): void {
    const { agentId, taskId, attemptId } = session;
    const verdict = session.finalVerdict();
    const { deliverables, truncated } = this.measureDeliverables(session);
    const ended = this.execute(session, [
      {
        kind: "TaskCompleted",
        taskId,
        agentId,
        attemptId,
        result,
        usage: session.totalUsage(usage) ?? usage,
        ...(verdict ? { verdict } : {}),
        ...(deliverables.length > 0 ? { deliverables } : {}),
        ...(truncated ? { deliverablesTruncated: true } : {}),
      },
      activityChanged(session, "done"),
    ]);
    if (ended) this.authHealth?.accepted();
  }

  /**
   * Livrables de la tâche, mesurés maintenant : un fichier supprimé, sorti du projet (lien) ou devenu
   * sensible est retiré (mêmes règles que la lecture).
   */
  private measureDeliverables(
    session: AgentSession,
  ): ReturnType<AgentSession["deliverables"]["report"]> {
    const project = session.projectDirectory;
    const fs = this.fs;
    if (project === undefined || fs === undefined) return { deliverables: [], truncated: false };
    return session.deliverables.report((path) => {
      const parsed = parseProjectFilePath(path);
      if (!parsed.ok) return null;
      const file = resolveProjectFile(fs, project, parsed.segments);
      return file.ok ? file.size : null;
    });
  }

  fail(session: AgentSession, reason: TaskFailureReason, message: string, usage?: TaskUsage): void {
    const { agentId, taskId, attemptId } = session;
    const total = session.totalUsage(usage);
    const ended = this.execute(session, [
      {
        kind: "TaskFailed",
        taskId,
        agentId,
        attemptId,
        reason,
        message,
        ...(total ? { usage: total } : {}),
      },
      activityChanged(session, "error"),
    ]);
    if (ended && reason === "not_signed_in") void this.authHealth?.rejected();
  }

  /** L'agent attend une réponse (#326) : fin de la tentative, ni succès ni échec, agent au repos. */
  ask(session: AgentSession, question: string): boolean {
    const { agentId, taskId, attemptId } = session;
    return this.execute(session, [
      { kind: "TaskQuestionAsked", taskId, agentId, attemptId, question },
      { kind: "AgentActivityChanged", agentId, activity: "idle" },
    ]);
  }

  interrupt(session: AgentSession): void {
    this.execute(session, this.interruption(session));
  }

  private interruption(session: AgentSession): DomainEvent[] {
    const { agentId, taskId, attemptId } = session;
    const usage = session.totalUsage();
    return [
      {
        kind: "TaskFailed",
        taskId,
        agentId,
        attemptId,
        reason: "interrupted",
        message: "tâche interrompue",
        ...(usage ? { usage } : {}),
      },
      { kind: "AgentActivityChanged", agentId, activity: "idle" },
    ];
  }
}
