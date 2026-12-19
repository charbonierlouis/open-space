import {
  type Id,
  isForbiddenToolDenial,
  skillLevelOf,
  type StepKind,
  type TaskRejectionReason,
} from "@open-space/shared/domain";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
import { parseBrowserToolName } from "../domain/browser/tool-input";
import { errorMessage } from "../domain/errors";
import { isNotSignedInError, NOT_SIGNED_IN_MESSAGE } from "../domain/sessions/not-signed-in";
import type { AgentSession } from "../domain/sessions/agent-session";
import type { SessionPool } from "../domain/sessions/session-pool";
import type { SessionSpec } from "../domain/sessions/session-spec";
import {
  mentionedSkills,
  neutralizeLeadingSlash,
  skillTriggerNotice,
} from "../domain/sessions/skill-trigger";
import type { DiscoveredSkill } from "../domain/workspace/skill-discovery";
import { connectorToolLevel, isAutoApprovedConnectorTool } from "../domain/tools/session-tools";
import type { ToolRef } from "../domain/tools/tool-ref";
import type { AgentActionDesk } from "./agent-action-desk";
import { organisationCallbacks } from "./create-agent-task";
import type { DiscoverWorkspaceSkills } from "./discover-workspace-skills";
import { announceActivity } from "./announce-activity";
import type { BrowserSessions } from "./browser-sessions";
import { DeclareDeliverable } from "./declare-deliverable";
import type { FinishSession } from "./finish-session";
import { alwaysAllowRaise } from "../domain/permissions/always-allow";
import { guardToolUse, writesAutoExecutedFile } from "./guard-tool-use";
import type { HandleSessionMessage } from "./handle-session-message";
import type { ToolGuardOptions } from "./guard-tool-use";
import type {
  AgentSessionLauncher,
  PermissionAsk,
  SessionCallbacks,
} from "./ports/agent-session-launcher";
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
  /**
   * Contexte d'organisation (#212, validé par l'interface) : sa présence ouvre les outils
   * d'organisation de la session ; absent, la session est celle d'avant.
   */
  organisation?: OrganisationContext;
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
  /** Actions d'organisation (#212) : création de tâches demandée par l'agent. */
  agentActions: Pick<AgentActionDesk, "request">;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
  /** Skills de l'espace de travail (#209) ; absent : aucune skill n'est fournie aux sessions. */
  skills?: DiscoverWorkspaceSkills;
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
    organisation,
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

    runs.track(session, this.run(session, cwd.path, prompt, signal, selection, organisation));
  }

  private async run(
    session: AgentSession,
    cwd: string,
    prompt: string,
    signal: AbortSignal,
    selection: ToolSelection,
    organisation: OrganisationContext | undefined,
  ): Promise<void> {
    const { launcher, finish, handleMessage, tools } = this.deps;
    try {
      // Skills de l'espace de travail (#209) : découvertes une fois, au démarrage de la tâche ; une
      // lecture du disque qui échoue fait échouer la tâche proprement (jamais d'agent bloqué).
      const skills: readonly DiscoveredSkill[] =
        this.deps.skills?.execute(cwd, this.deps.workspaceRoot) ?? [];
      // Jetons OAuth proches de l'échéance : renouvelés avant le lancement (#191). Sans eux, le
      // lancement reste immédiat ; un jeton échu et non renouvelable retire l'outil (`expired`).
      const { loaded, expired } = tools.oauthRenewal.hasWork(selection.loaded)
        ? await tools.oauthRenewal.prepare(selection.loaded)
        : { loaded: selection.loaded, expired: [] };
      if (session.finished) return;
      // Une skill sur « Jamais » n'est pas fournie à la session ; les autres sont citables par `/nom`.
      const provided = skills.filter(
        (skill) => skillLevelOf(session.skillLevels, skill.name) !== "never",
      );
      const skillNotice = skillTriggerNotice(
        mentionedSkills(
          prompt,
          provided.map((skill) => skill.name),
        ),
      );
      const messages = launcher.launch(
        {
          spec: session.spec,
          // Jamais de `/` en tête : le SDK développerait la skill sans passer par la garde (#209).
          prompt: neutralizeLeadingSlash(prompt),
          skills: provided,
          ...(skillNotice === undefined ? {} : { skillNotice }),
          stepKind: session.stepKind,
          cwd,
          tools: loaded.map((tool) => tool.launch),
          unavailableTools: [...selection.unavailable, ...expired],
          browser: selection.browser !== undefined,
        },
        this.callbacks(
          session,
          cwd,
          loaded,
          signal,
          selection.browser !== undefined,
          skills.map((skill) => skill.name),
          organisation,
        ),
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
      if (isNotSignedInError(err)) finish.fail(session, "not_signed_in", NOT_SIGNED_IN_MESSAGE);
      else finish.fail(session, "execution_error", errorMessage(err));
    }
  }

  /** Décisions du cœur pendant l'exécution : garde d'outils (confinement) et demandes à l'utilisateur. */
  private callbacks(
    session: AgentSession,
    cwd: string,
    loaded: readonly LoadedTool[],
    signal: AbortSignal,
    hasBrowser: boolean,
    skillNames: readonly string[],
    organisation: OrganisationContext | undefined,
  ): SessionCallbacks {
    const { fs, requestPermission, tools, browser, logger, agentActions } = this.deps;
    const { toolApproval, requestableTools } = session.spec;
    // Connecteurs reliés (#207) : les plugins n'en sont pas, ni le serveur interne ni le navigateur.
    const connectorIds = loaded.filter((t) => t.launch.kind !== "plugin").map((t) => t.id);
    // Relu à chaque appel : « Toujours autoriser » relève les droits de la session en cours (#207).
    const guardOptions = (): ToolGuardOptions => {
      const { allowedTools, connectorLevels, skillLevels } = session;
      return {
        cwd,
        allowedTools,
        toolApproval,
        ...(requestableTools === undefined ? {} : { requestableTools }),
        ...(connectorLevels === undefined ? {} : { connectorLevels, connectorIds }),
        ...(skillNames.length === 0
          ? {}
          : { skills: skillNames, ...(skillLevels === undefined ? {} : { skillLevels }) }),
        stepKind: session.stepKind,
        browser: hasBrowser,
        ...(organisation === undefined ? {} : { organisation: true }),
        ...(organisation?.workflows === undefined ? {} : { organisationWorkflows: true }),
      };
    };
    // « Toujours autoriser » (#207) : la règle est au domaine, la session porte l'état relevé.
    const raiseFor = (ask: PermissionAsk) => () => {
      const options = guardOptions();
      const raise = alwaysAllowRaise({
        tool: ask.tool,
        connectorIds,
        ...(session.connectorLevels === undefined
          ? {}
          : { connectorLevels: session.connectorLevels }),
        input: ask.input,
        skills: skillNames,
        ...(session.skillLevels === undefined ? {} : { skillLevels: session.skillLevels }),
        allowedTools: session.allowedTools,
        toolApproval,
        ...(requestableTools === undefined ? {} : { requestableTools }),
        writesAutoExecutedFile: writesAutoExecutedFile(fs, options, ask.tool, ask.input),
      });
      if (raise?.kind === "connector") session.raiseConnector(raise.connectorId);
      else if (raise?.kind === "tools") session.allowWithoutAsking(raise.tools);
      else if (raise?.kind === "skill") session.raiseSkill(raise.skill);
    };
    // Outils de connecteurs annotés lecture seule par un serveur RELIÉ de cette session.
    const readOnlyTools = new Set<string>();
    return {
      guard: async (call) => {
        const decision = guardToolUse(
          fs,
          guardOptions(),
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
        // Même décision que la garde (#207) : sans demande si elle est `none` ou un refus.
        const decision = guardToolUse(
          fs,
          guardOptions(),
          ask.tool,
          ask.input,
          readOnlyTools.has(ask.tool),
        );
        if (decision.decision === "deny") {
          return Promise.resolve({ behavior: "deny", message: decision.reason });
        }
        // Les outils du navigateur se jugent dans leur gestionnaire (#120) : jamais accordés ici.
        if (decision.decision === "none" && parseBrowserToolName(ask.tool) === undefined) {
          return Promise.resolve({ behavior: "allow" });
        }
        // `ask` : sans niveaux (ancienne règle), lecture seule + auto_read_only passe sans demande.
        return connectorToolLevel(connectorIds, session.connectorLevels, ask.tool, false) ===
          undefined && isAutoApprovedConnectorTool(toolApproval, readOnlyTools, ask.tool)
          ? Promise.resolve({ behavior: "allow" })
          : requestPermission.execute(session, ask, signal, undefined, raiseFor(ask));
      },
      recordVerdict: (input) => session.recordVerdict(input),
      declareDeliverable: (input) => new DeclareDeliverable(fs).execute(session, input),
      runBrowserTool: (call) => browser.run.execute(session, call, signal),
      ...(organisation === undefined
        ? {}
        : { organisation: organisationCallbacks(agentActions, session, organisation) }),
      reportMcpServers: (states) => {
        for (const name of tools.runtimeStatus.apply(loaded, states)) readOnlyTools.add(name);
      },
    };
  }
}
