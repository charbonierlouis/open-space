import {
  CONNECTOR_NEVER_MESSAGE,
  type Id,
  isForbiddenToolDenial,
  isOperatingTool,
  type StepKind,
  type TaskRejectionReason,
} from "@open-space/shared/domain";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
import { errorMessage } from "../domain/errors";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { SessionSpec } from "../domain/sessions/session-spec";
import { connectorToolLevel, isAutoApprovedConnectorTool } from "../domain/tools/session-tools";
import type { ToolRef } from "../domain/tools/tool-ref";
import { announceActivity } from "./announce-activity";
import type { BrowserSessions } from "./browser-sessions";
import { DeclareDeliverable } from "./declare-deliverable";
import type { FinishSession } from "./finish-session";
import { guardToolUse } from "./guard-tool-use";
import type { HandleSessionMessage } from "./handle-session-message";
import type { AgentSessionLauncher, SessionCallbacks } from "./ports/agent-session-launcher";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import type { RequestPermission } from "./request-permission";
import type { RunBrowserTool } from "./run-browser-tool";
import { resolveWorkingDirectory } from "./resolve-working-directory";
import type { SessionRuns } from "./session-runs";
import type { LoadedTool, ToolSelection } from "./select-session-tools";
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
  /** Outils reliés (#117) : sélection au démarrage, statuts rapportés par le moteur. */
  tools: SessionToolsPort;
  /** Navigateur piloté (#120) : sessions de navigation et exécution des outils. */
  browser: { sessions: BrowserSessions; run: RunBrowserTool };
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
  /** Journal local : refus d'un outil interdit (#69), jamais l'entrée de l'outil. */
  logger: Logger;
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
  }: AssignTaskCommand): void {
    const { pool, fs, publisher, runs } = this.deps;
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
    session.useProjectDirectory(cwd.path);
    const signal = runs.open(session);
    // Navigateur relié : session de navigation ouverte (rien n'est lancé avant le premier usage).
    if (selection.browser) {
      this.deps.browser.sessions.open(session, {
        executable: selection.browser.executable,
        policy: browser ?? {},
      });
    }
    publisher.publish({
      kind: "TaskStarted",
      taskId,
      agentId,
      attemptId,
      ...(selection.unavailable.length > 0 ? { unavailableTools: selection.unavailable } : {}),
    });
    announceActivity(publisher, session, "thinking");

    runs.track(session, this.run(session, cwd.path, prompt, signal, selection));
  }

  private async run(
    session: AgentSession,
    cwd: string,
    prompt: string,
    signal: AbortSignal,
    selection: ToolSelection,
  ): Promise<void> {
    const { launcher, finish, handleMessage, tools } = this.deps;
    try {
      // Jetons OAuth proches de l'échéance : renouvelés avant le lancement (#191). Sans eux, le
      // lancement reste immédiat ; un jeton échu et non renouvelable retire l'outil (`expired`).
      const { loaded, expired } = tools.oauthRenewal.hasWork(selection.loaded)
        ? await tools.oauthRenewal.prepare(selection.loaded)
        : { loaded: selection.loaded, expired: [] };
      if (session.finished) return;
      const messages = launcher.launch(
        {
          spec: session.spec,
          prompt,
          stepKind: session.stepKind,
          cwd,
          tools: loaded.map((tool) => tool.launch),
          unavailableTools: [...selection.unavailable, ...expired],
          browser: selection.browser !== undefined,
        },
        this.callbacks(session, cwd, loaded, signal, selection.browser !== undefined),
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
  private callbacks(
    session: AgentSession,
    cwd: string,
    loaded: readonly LoadedTool[],
    signal: AbortSignal,
    hasBrowser: boolean,
  ): SessionCallbacks {
    const { fs, requestPermission, tools, browser, logger } = this.deps;
    const { allowedTools, toolApproval, requestableTools, connectorLevels } = session.spec;
    // Connecteurs reliés (#207) : les plugins n'en sont pas, ni le serveur interne ni le navigateur.
    const connectorIds = loaded.filter((t) => t.launch.kind !== "plugin").map((t) => t.id);
    const guardOptions = {
      cwd,
      allowedTools,
      toolApproval,
      ...(requestableTools === undefined ? {} : { requestableTools }),
      ...(connectorLevels === undefined ? {} : { connectorLevels, connectorIds }),
      stepKind: session.stepKind,
      browser: hasBrowser,
    };
    // Outils de connecteurs annotés lecture seule par un serveur RELIÉ de cette session.
    const readOnlyTools = new Set<string>();
    return {
      guard: async (call) => {
        const decision = guardToolUse(
          fs,
          guardOptions,
          call.tool,
          call.input,
          readOnlyTools.has(call.tool),
        );
        // Outil interdit (#69) : trace locale de l'agent et de l'outil, jamais de l'entrée.
        if (isForbiddenToolDenial(decision)) {
          logger.info(`outil interdit refusé : agent ${session.spec.agentId}, outil ${call.tool}`);
        }
        return decision;
      },
      askPermission: (ask, signal) => {
        // Outil de fonctionnement et niveau du connecteur (#207) : décidés sans demande.
        if (isOperatingTool(ask.tool)) {
          const verdict = guardToolUse(fs, guardOptions, ask.tool, ask.input);
          if (verdict.decision === "deny") {
            return Promise.resolve({ behavior: "deny", message: verdict.reason });
          }
          return Promise.resolve({ behavior: "allow" });
        }
        const level = connectorToolLevel(
          connectorIds,
          connectorLevels,
          ask.tool,
          readOnlyTools.has(ask.tool),
        );
        if (level === "auto") return Promise.resolve({ behavior: "allow" });
        if (level === "never") {
          return Promise.resolve({ behavior: "deny", message: CONNECTOR_NEVER_MESSAGE });
        }
        // `ask` : toujours demandé ; sans niveaux (ancienne règle) : lecture seule + auto_read_only.
        return level === undefined &&
          isAutoApprovedConnectorTool(toolApproval, readOnlyTools, ask.tool)
          ? Promise.resolve({ behavior: "allow" })
          : requestPermission.execute(session, ask, signal);
      },
      recordVerdict: (input) => session.recordVerdict(input),
      declareDeliverable: (input) => new DeclareDeliverable(fs).execute(session, input),
      runBrowserTool: (call) => browser.run.execute(session, call, signal),
      reportMcpServers: (states) => {
        for (const name of tools.runtimeStatus.apply(loaded, states)) readOnlyTools.add(name);
      },
    };
  }
}
