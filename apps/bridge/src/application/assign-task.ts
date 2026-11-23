import type { Id, TaskRejectionReason } from "@open-space/shared/domain";
import { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";
import { activityChanged } from "../domain/sessions/events";
import type { SessionSpec } from "../domain/sessions/session-spec";
import type { FinishSession } from "./finish-session";
import { guardToolUse } from "./guard-tool-use";
import type { HandleSessionMessage } from "./handle-session-message";
import type { AgentSessionLauncher, SessionCallbacks } from "./ports/agent-session-launcher";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import type { RequestPermission } from "./request-permission";
import { resolveWorkingDirectory } from "./resolve-working-directory";
import type { SessionRuns } from "./session-runs";

export interface AssignTaskCommand {
  taskId: Id;
  spec: SessionSpec;
  prompt: string;
}

export interface AssignTaskDeps {
  launcher: AgentSessionLauncher;
  fs: WorkspaceFileSystem;
  publisher: DomainEventPublisher;
  pool: SessionPool;
  runs: SessionRuns;
  finish: FinishSession;
  handleMessage: HandleSessionMessage;
  requestPermission: RequestPermission;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Affecte une tâche à un agent : vérifie dans l'ordre task_already_running, agent_busy,
 * capacity_reached puis le dossier de travail ; sinon démarre la session et lit ses messages.
 */
export class AssignTask {
  constructor(private readonly deps: AssignTaskDeps) {}

  execute({ taskId, spec, prompt }: AssignTaskCommand): void {
    const { pool, fs, publisher, runs } = this.deps;
    const agentId = spec.agentId;
    const reject = (reason: TaskRejectionReason, message: string) =>
      publisher.publish({ kind: "TaskRejected", taskId, agentId, reason, message });

    const rejection = pool.admit(taskId, agentId);
    if (rejection) return reject(rejection.reason, rejection.message);
    const cwd = resolveWorkingDirectory(fs, this.deps.workspaceRoot, spec.workingDirectory);
    if (!cwd.ok) return reject("invalid_working_directory", cwd.message);

    const session = new AgentSession(taskId, spec);
    pool.register(session);
    const signal = runs.open(session);
    publisher.publish({ kind: "TaskStarted", taskId, agentId });
    publisher.publish(activityChanged(session, "thinking"));

    runs.track(session, this.run(session, cwd.path, prompt, signal));
  }

  private async run(
    session: AgentSession,
    cwd: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<void> {
    const { launcher, finish, handleMessage } = this.deps;
    try {
      const messages = launcher.launch(
        { spec: session.spec, prompt, cwd },
        this.callbacks(session, cwd),
        signal,
      );
      for await (const message of messages) {
        if (session.finished) break;
        handleMessage.execute(session, message);
        // Résultat final reçu : on sort tout de suite (le flux se ferme) au lieu d'attendre un
        // éventuel message suivant, qui laisserait l'agent « occupé ».
        if (session.finished) break;
      }
      finish.fail(session, "execution_error", "la session s'est terminée sans résultat");
    } catch (err) {
      finish.fail(session, "execution_error", errorMessage(err));
    }
  }

  /** Décisions du cœur pendant l'exécution : garde d'outils (confinement) et demandes à l'utilisateur. */
  private callbacks(session: AgentSession, cwd: string): SessionCallbacks {
    const { fs, requestPermission, workspaceRoot } = this.deps;
    const { allowedTools, toolApproval } = session.spec;
    const guardOptions = { workspaceRoot, cwd, allowedTools, toolApproval };
    return {
      guard: async (call) => guardToolUse(fs, guardOptions, call.tool, call.input),
      askPermission: (ask, signal) => requestPermission.execute(session, ask, signal),
    };
  }
}
