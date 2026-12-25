import { describeToolUse } from "../domain/sessions/activity";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionMessage } from "../domain/sessions/session-message";
import { announceActivity } from "./announce-activity";
import type { FinishSession } from "./finish-session";
import { parseProjectFilePath } from "../domain/workspace/project-file-path";
import { isSensitivePath } from "../domain/workspace/sensitive-paths";
import type { PendingPermissionDesk } from "./pending-permission-desk";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { locateInProject } from "./resolve-project-file";
import type { TrackClaudeUsage } from "./track-claude-usage";

/** Traduit un message de la session en événements de domaine (et termine la tâche au résultat final). */
export class HandleSessionMessage {
  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly desk: PendingPermissionDesk,
    private readonly finish: FinishSession,
    /** Disque : un `Write` ne crée un livrable que si sa cible n'existait pas (#124). */
    private readonly fs: WorkspaceFileSystem,
    /** Utilisation de Claude (#15) : alimentée par les limites que le moteur observe. */
    private readonly usage: Pick<TrackClaudeUsage, "observe">,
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
        if (tool === "Write") this.watchWrite(session, toolUseId, input);
        // Le moteur peut demander une permission avant que ce message ne soit traité : tant qu'une
        // demande attend, `waiting_permission` ne doit pas être écrasé.
        if (!this.desk.isWaiting(session)) {
          const { activity, detail } = describeToolUse(tool, input);
          announceActivity(this.publisher, session, activity, detail);
        }
        return;
      }
      case "tool_results":
        for (const { toolUseId, isError, content } of message.results) {
          session.deliverables.settleWrite(toolUseId, isError);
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
          announceActivity(this.publisher, session, "thinking");
        }
        return;
      case "message_read":
        if (session.messages.markRead(message.messageId)) {
          const { attemptId } = session;
          const { messageId } = message;
          this.publisher.publish({
            kind: "TaskMessageRead",
            taskId,
            agentId,
            attemptId,
            messageId,
          });
        }
        return;
      case "rate_limit":
        this.usage.observe(message.readings);
        return;
      case "completed":
        this.finish.complete(session, message.result, message.usage);
        return;
      case "failed":
        this.finish.fail(session, message.reason, message.message, message.usage);
        return;
    }
  }

  /**
   * Un `Write` dont la cible (dans le projet, non sensible) n'existe pas encore : suivi jusqu'à son
   * résultat, qui en fera un livrable `created` s'il n'est pas en erreur. `Edit` et `MultiEdit`
   * n'en produisent jamais (revue des changements).
   */
  private watchWrite(session: AgentSession, toolUseId: string, input: unknown): void {
    const project = session.projectDirectory;
    if (project === undefined || typeof input !== "object" || input === null) return;
    const target = (input as Record<string, unknown>).file_path;
    if (typeof target !== "string" || target === "") return;
    const location = locateInProject(this.fs, project, target);
    if (location === null) return;
    const parsed = parseProjectFilePath(location.relative);
    if (!parsed.ok || isSensitivePath(parsed.segments)) return;
    // Existant (fichier ou dossier) : c'est une modification, pas une création.
    if (this.fs.stat(location.real) !== null) return;
    session.deliverables.watchWrite(toolUseId, parsed.path);
  }
}
