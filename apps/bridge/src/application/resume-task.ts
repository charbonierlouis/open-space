import type { TaskControlRejectionReason } from "@open-space/shared/domain";
import type { TaskControlRejected } from "../domain/sessions/events";
import type { SessionPool } from "../domain/sessions/session-pool";
import { RESUME_PROMPT } from "../domain/sessions/task-pause";
import type { AssignTaskCommand } from "./assign-task";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveWorkingDirectory } from "./resolve-working-directory";
import type { RunSession } from "./run-session";
import type { SessionToolsPort } from "./tool-core";

/** Configuration ACTUELLE de l'agent, comme à l'affectation, sans consigne ni sorte d'étape. */
export type ResumeTaskCommand = Omit<AssignTaskCommand, "prompt" | "stepKind">;

export interface ResumeTaskDeps {
  pool: SessionPool;
  fs: WorkspaceFileSystem;
  sessions: RunSession;
  tools: SessionToolsPort;
  workspaceRoot: string;
}

/**
 * Reprend une tâche en pause là où elle en était (#422), par le même chemin qu'une affectation : garde,
 * outils et droits sont recalculés. Un refus laisse la tâche en pause.
 */
export class ResumeTask {
  constructor(private readonly deps: ResumeTaskDeps) {}

  /** `null` : la tâche a repris (`TaskResumed`). Sinon, refus à répondre à l'émetteur seul. */
  execute({
    taskId,
    attemptId,
    spec,
    tools,
    browser,
    organisation,
    canAskUser = false,
  }: ResumeTaskCommand): TaskControlRejected | null {
    const { pool, fs, workspaceRoot } = this.deps;
    const reject = (reason: TaskControlRejectionReason): TaskControlRejected => ({
      kind: "TaskControlRejected",
      command: "resume",
      taskId,
      attemptId,
      reason,
    });
    const paused = pool.findPaused(taskId);
    if (!paused) return reject(pool.findByTask(taskId) ? "not_paused" : "task_finished");
    if (paused.attemptId !== attemptId) return reject("attempt_mismatch");
    if (paused.agentId !== spec.agentId) return reject("agent_mismatch");
    // Le moteur range ses conversations par dossier : ailleurs, celle-ci serait introuvable.
    const cwd = resolveWorkingDirectory(fs, workspaceRoot, spec.workingDirectory);
    if (!cwd.ok || cwd.path !== paused.projectDirectory) return reject("project_changed");

    const session = pool.resume(paused, spec);
    if (!session) return reject("capacity_reached");
    const { conversationId, prompt } = session;
    this.deps.sessions.execute(session, "TaskResumed", {
      cwd: cwd.path,
      // Pause avant toute réponse de l'agent : rien à reprendre, la tâche repart de sa consigne.
      prompt: conversationId === undefined ? (prompt ?? RESUME_PROMPT) : RESUME_PROMPT,
      resume: conversationId,
      selection: this.deps.tools.selectSessionTools.execute(tools ?? []),
      browser,
      organisation,
      canAskUser,
    });
    return null;
  }
}
