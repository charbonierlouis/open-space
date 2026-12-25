import {
  type Id,
  isForbiddenToolDenial,
  skillLevelOf,
  type StepKind,
  type TaskRejectionReason,
} from "@open-space/shared/domain";
import type { OrganisationContext } from "../domain/organisation/organisation-context";
import type { BrowserPolicy } from "../domain/browser/browser-policy";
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
import type { ToolRef } from "../domain/tools/tool-ref";
import type { ListConnectors } from "./list-connectors";
import type { ConnectorTrustRegistry } from "./ports/connector-trust-registry";
import type { AgentActionDesk } from "./agent-action-desk";
import { organisationCallbacks } from "./create-agent-task";
import type { DiscoverWorkspaceSkills } from "./discover-workspace-skills";
import { announceActivity } from "./announce-activity";
import type { BrowserSessions } from "./browser-sessions";
import { AskUser } from "./ask-user";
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
import type { ToolSelection } from "./select-session-tools";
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
  launcher: AgentSessionLauncher;
  fs: WorkspaceFileSystem;
  publisher: DomainEventPublisher;
  pool: SessionPool;
  runs: SessionRuns;
  finish: FinishSession;
  handleMessage: HandleSessionMessage;
  requestPermission: RequestPermission;
  /** Outils reliés (#117) : sélection au démarrage. */
  tools: SessionToolsPort;
  /** Liste des connecteurs Claude Code (#290) : reçoit l'état des serveurs vus par la session. */
  connectors?: Pick<ListConnectors, "observe">;
  /** Connecteurs autorisés automatiquement (#296) : relus à chaque appel d'outil ; absent : aucun. */
  connectorTrust?: Pick<ConnectorTrustRegistry, "isTrusted">;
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
    canAskUser = false,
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

    runs.track(
      session,
      this.run(session, cwd.path, prompt, signal, selection, organisation, canAskUser),
    );
  }

  private async run(
    session: AgentSession,
    cwd: string,
    prompt: string,
    signal: AbortSignal,
    selection: ToolSelection,
    organisation: OrganisationContext | undefined,
    canAskUser: boolean,
  ): Promise<void> {
    const { launcher, finish, handleMessage, runs } = this.deps;
    try {
      // Skills de l'espace de travail (#209) : découvertes une fois, au démarrage de la tâche ; une
      // lecture du disque qui échoue fait échouer la tâche proprement (jamais d'agent bloqué).
      const skills: readonly DiscoveredSkill[] =
        this.deps.skills?.execute(cwd, this.deps.workspaceRoot) ?? [];
      const { loaded } = selection;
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
          unavailableTools: [...selection.unavailable],
          browser: selection.browser !== undefined,
        },
        this.callbacks(
          session,
          cwd,
          signal,
          selection.browser !== undefined,
          skills.map((skill) => skill.name),
          organisation,
          canAskUser,
        ),
        signal,
      );
      runs.attach(session, messages);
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
    signal: AbortSignal,
    hasBrowser: boolean,
    skillNames: readonly string[],
    organisation: OrganisationContext | undefined,
    canAskUser: boolean,
  ): SessionCallbacks {
    const { fs, requestPermission, connectors, connectorTrust, browser, logger, agentActions } =
      this.deps;
    const { toolApproval, requestableTools } = session.spec;
    // Serveurs MCP chargés par cette session (#290) : connecteurs Claude Code admis, serveurs refusés
    // (source non admise), connecteurs ouverts par « Toujours autoriser ».
    const { mcpServers } = session;
    // Relu à chaque appel : « Toujours autoriser » relève les droits de la session en cours (#207).
    const guardOptions = (): ToolGuardOptions => {
      const { allowedTools, skillLevels } = session;
      return {
        cwd,
        allowedTools,
        toolApproval,
        ...(requestableTools === undefined ? {} : { requestableTools }),
        connectorServers: mcpServers.connectorNames(),
        refusedServers: mcpServers.refusedNames(),
        openServers: mcpServers.openNames(),
        // Relu à chaque appel : retirer l'autorisation prend effet dès l'appel suivant (#296).
        ...(connectorTrust === undefined
          ? {}
          : { trustedServers: mcpServers.trustedNames((c) => connectorTrust.isTrusted(c)) }),
        knownServers: mcpServers.knownNames(),
        ...(skillNames.length === 0
          ? {}
          : { skills: skillNames, ...(skillLevels === undefined ? {} : { skillLevels }) }),
        stepKind: session.stepKind,
        browser: hasBrowser,
        ...(organisation === undefined ? {} : { organisation: true }),
        ...(organisation?.workflows === undefined ? {} : { organisationWorkflows: true }),
        ...(canAskUser ? { questions: true } : {}),
      };
    };
    // « Toujours autoriser » (#207) : la règle est au domaine, la session porte l'état relevé.
    const raiseFor = (ask: PermissionAsk) => () => {
      const options = guardOptions();
      const raise = alwaysAllowRaise({
        tool: ask.tool,
        connectorServers: mcpServers.connectorNames(),
        refusedServers: mcpServers.refusedNames(),
        input: ask.input,
        skills: skillNames,
        ...(session.skillLevels === undefined ? {} : { skillLevels: session.skillLevels }),
        allowedTools: session.allowedTools,
        toolApproval,
        ...(requestableTools === undefined ? {} : { requestableTools }),
        writesAutoExecutedFile: writesAutoExecutedFile(fs, options, ask.tool, ask.input),
      });
      if (raise?.kind === "connector") mcpServers.open(raise.server);
      else if (raise?.kind === "tools") session.allowWithoutAsking(raise.tools);
      else if (raise?.kind === "skill") session.raiseSkill(raise.skill);
    };
    return {
      guard: async (call) => {
        const decision = guardToolUse(
          fs,
          guardOptions(),
          call.tool,
          call.input,
          mcpServers.isReadOnlyTool(call.tool, call.mcpServer),
          call.mcpServer,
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
          mcpServers.isReadOnlyTool(ask.tool, ask.mcpServer),
          ask.mcpServer,
        );
        if (decision.decision === "deny") {
          return Promise.resolve({ behavior: "deny", message: decision.reason });
        }
        // Le moteur n'a plus aucune règle d'autorisation (#290, verrou sur les règles de permission) :
        // c'est ici que « sans demande » devient `allow`. Les outils du navigateur relié en font
        // partie : leur gestionnaire juge ensuite l'action elle-même (#120).
        if (decision.decision === "none") return Promise.resolve({ behavior: "allow" });
        return requestPermission.execute(session, ask, signal, undefined, raiseFor(ask));
      },
      recordVerdict: (input) => session.recordVerdict(input),
      declareDeliverable: (input) => new DeclareDeliverable(fs).execute(session, input),
      runBrowserTool: (call) => browser.run.execute(session, call, signal),
      ...(organisation === undefined
        ? {}
        : { organisation: organisationCallbacks(agentActions, session, organisation) }),
      ...(canAskUser
        ? {
            askUser: (input) =>
              new AskUser(this.deps.pool, this.deps.runs, this.deps.finish).execute(session, input),
          }
        : {}),
      reportMcpServers: (states) => {
        mcpServers.report(states);
        connectors?.observe(states.map(({ name, status, source }) => ({ name, status, source })));
      },
    };
  }
}
