import { type Id, type StepKind, type TaskRejectionReason } from "@open-space/shared/domain";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { SessionSpec } from "../domain/sessions/session-spec";
import type { ToolRef } from "../domain/tools/tool-ref";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveWorkingDirectory } from "./resolve-working-directory";
import type { RunSession } from "./run-session";
import type { SessionToolsPort } from "./tool-core";

export interface AssignTaskCommand {
  taskId: Id;
  /** Tentative à l'origine de la commande, renvoyée dans les événements de tâche. */
  attemptId: Id;
  spec: SessionSpec;
  prompt: string;
  /** Sorte d'étape ; absente = `work`. */
  stepKind?: StepKind;
  /** Outils effectifs de l'agent (#117, valeurs non fiables) ; absent = aucun outil externe. */
  tools?: readonly ToolRef[];
  /** Politique du navigateur (#120, non fiable) ; ignorée sans l'outil `browser` relié. */
  browser?: BrowserPolicy;
  /**
   * Contexte d'organisation (#212, validé par l'interface) : sa présence ouvre les outils
   * d'organisation de la session ; absent, la session est celle d'avant.
   */
  organisation?: OrganisationContext;
  /** L'app qui confie la tâche sait traiter une question de l'agent (#326) : ouvre `ask_user`. */
  canAskUser?: boolean;
}

export interface AssignTaskDeps {
  fs: WorkspaceFileSystem;
  publisher: DomainEventPublisher;
  pool: SessionPool;
  /** Lancement et lecture de la session admise. */
  sessions: RunSession;
  /** Outils reliés (#117) : sélection au démarrage. */
  tools: SessionToolsPort;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
}

/**
 * Affecte une tâche à un agent : vérifie dans l'ordre task_already_running, agent_busy,
 * capacity_reached puis le dossier de travail ; sinon démarre la session et lit ses messages.
 */
export class AssignTask {
  constructor(private readonly deps: AssignTaskDeps) {}

  execute({
    taskId,
    attemptId,
    spec,
    prompt,
    stepKind = "work",
    tools,
    browser,
    organisation,
    canAskUser = false,
  }: AssignTaskCommand): void {
    const { pool, fs, publisher } = this.deps;
    const agentId = spec.agentId;
    const reject = (reason: TaskRejectionReason, message: string) =>
      publisher.publish({ kind: "TaskRejected", taskId, agentId, attemptId, reason, message });

    const rejection = pool.admit(taskId, agentId);
    if (rejection) return reject(rejection.reason, rejection.message);
    const cwd = resolveWorkingDirectory(fs, this.deps.workspaceRoot, spec.workingDirectory);
    if (!cwd.ok) return reject("invalid_working_directory", cwd.message);

    // Seuls les outils reliés localement sont chargés ; jamais d'invite ici (aucun démarrage auto).
    const selection = this.deps.tools.selectSessionTools.execute(tools ?? []);
    const session = pool.start(taskId, attemptId, spec, stepKind);
    session.usePrompt(prompt);
    this.deps.sessions.execute(session, "TaskStarted", {
      cwd: cwd.path,
      prompt,
      selection,
      browser,
      organisation,
      canAskUser,
    });
  }
}
