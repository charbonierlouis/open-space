import { FinishedTaskLog } from "../domain/sessions/finished-task-log";
import { SessionPool } from "../domain/sessions/session-pool";
import { AgentActionDesk } from "./agent-action-desk";
import type { AgentActionAudience } from "./ports/agent-action-audience";
import { BrowserSessions } from "./browser-sessions";
import { AssignTask } from "./assign-task";
import type { ListConnectors } from "./list-connectors";
import { DiscoverWorkspaceSkills } from "./discover-workspace-skills";
import type { WorkspaceSkillReader } from "./ports/workspace-skill-reader";
import { FinishSession } from "./finish-session";
import { HandleSessionMessage } from "./handle-session-message";
import { InterruptAgent } from "./interrupt-agent";
import { PendingPermissionDesk } from "./pending-permission-desk";
import type { AgentSessionLauncher } from "./ports/agent-session-launcher";
import type { BrowserAudience } from "./ports/browser-audience";
import type { BrowserDriver } from "./ports/browser-driver";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { IdGenerator } from "./ports/id-generator";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { ReplayPendingPermissions } from "./replay-pending-permissions";
import { RequestPermission } from "./request-permission";
import { RunBrowserTool } from "./run-browser-tool";
import { StopBrowser } from "./stop-browser";
import { ReleaseBrowserWatcher, UnwatchBrowser, WatchBrowser } from "./watch-browser";
import { BrowserFrameStream, type BrowserFrameLimits } from "./browser-frame-stream";
import type { BrowserFrameChannel } from "./ports/browser-frame-channel";
import { ResumeBrowser, TakeOverBrowser } from "./take-over-browser";
import { PauseTask } from "./pause-task";
import { ResumeTask } from "./resume-task";
import { RunSession } from "./run-session";
import { SendTaskMessage } from "./send-task-message";
import { RespondToPermission } from "./respond-to-permission";
import { SessionRuns } from "./session-runs";
import { SnapshotSessions } from "./snapshot-sessions";
import type { SessionToolsPort } from "./tool-core";
import { Shutdown } from "./shutdown";
import type { ConnectorTrustRegistry } from "./ports/connector-trust-registry";
import type { ClaudeAuthHealth } from "./ports/claude-auth-health";
import type { ClaudeUsageSource } from "./ports/claude-usage-source";
import { TrackClaudeUsage } from "./track-claude-usage";

export interface SessionCoreDeps {
  launcher: AgentSessionLauncher;
  /** Authentification refusée retenue (#216) ; absent : aucune mémoire. */
  authHealth?: ClaudeAuthHealth;
  /** Outils reliés (#117). */
  tools: SessionToolsPort;
  /** Liste des connecteurs Claude Code (#290) ; absente : l'état des serveurs n'est pas relayé. */
  connectors?: Pick<ListConnectors, "observe">;
  /** Connecteurs autorisés automatiquement (#296), lus à chaque appel d'outil ; absent : aucun. */
  connectorTrust?: Pick<ConnectorTrustRegistry, "isTrusted">;
  fs: WorkspaceFileSystem;
  /** Accès disque aux skills de l'espace de travail (#209) ; absent : aucune skill n'est fournie. */
  skills?: WorkspaceSkillReader;
  clock: Clock;
  scheduler: Scheduler;
  ids: IdGenerator;
  publisher: DomainEventPublisher;
  logger: Logger;
  /** Navigateur piloté (#120) : pilote du navigateur et connexions qui le regardent. */
  browser: {
    driver: BrowserDriver;
    audience: BrowserAudience;
    frames: BrowserFrameChannel;
    /** Bornes des images (protocole) : cadence par connexion et taille maximale des données. */
    frameLimits: BrowserFrameLimits;
  };
  /**
   * Connexions négociées en v23 ou plus (actions d'organisation, #212) ; absent : aucune connexion,
   * `create_task` est refusé à l'appel.
   */
  agentActionAudience?: AgentActionAudience;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
  /** Nombre maximal de sessions simultanées. */
  maxConcurrentAgents: number;
  /** Lecture de l'utilisation de Claude hors tâche (#15) ; absente, seules les sessions l'alimentent. */
  usageSource?: ClaudeUsageSource;
  /** Bornes du journal des fins rejouées à une connexion tardive (nombre, durée en ms). */
  finishedLog: { maxEntries: number; retentionMs: number };
}

/** Cas d'usage du contexte « Sessions d'agents » câblés autour d'un état partagé (pool, demandes, boucles). */
export interface SessionCore {
  assignTask: AssignTask;
  interruptAgent: InterruptAgent;
  /** Message de l'utilisateur à un agent en tâche (#420). */
  sendTaskMessage: SendTaskMessage;
  /** Pause et reprise d'une tâche (#422). */
  pauseTask: PauseTask;
  resumeTask: ResumeTask;
  respondToPermission: RespondToPermission;
  replayPendingPermissions: ReplayPendingPermissions;
  /** Actions d'organisation demandées par les agents (#212) : réponses, rejeu, fermeture. */
  agentActions: AgentActionDesk;
  snapshotSessions: SnapshotSessions;
  shutdown: Shutdown;
  /** Utilisation de l'abonnement Claude (#15) : état, diffusion, remise à zéro. */
  usage: TrackClaudeUsage;
  stopBrowser: StopBrowser;
  watchBrowser: WatchBrowser;
  unwatchBrowser: UnwatchBrowser;
  releaseBrowserWatcher: ReleaseBrowserWatcher;
  takeOverBrowser: TakeOverBrowser;
  resumeBrowser: ResumeBrowser;
  /** Nombre de sessions actives. */
  readonly activeCount: number;
  /** Nombre de tâches en pause (#422) : aucune session ne tourne, mais un arrêt les perdrait. */
  readonly pausedCount: number;
  /** Nombre de sessions interrompues pas encore arrêtées (#81). */
  readonly stoppingCount: number;
  /** Nombre de boucles de lecture réellement actives (inclut les sessions interrompues pas encore arrêtées). */
  readonly runningCount: number;
}

export function createSessionCore(deps: SessionCoreDeps): SessionCore {
  const { launcher, fs, clock, scheduler, ids, publisher } = deps;
  const pool = new SessionPool(deps.maxConcurrentAgents);
  const desk = new PendingPermissionDesk();
  const runs = new SessionRuns(pool);
  const finishedLog = new FinishedTaskLog({ now: () => clock.now(), ...deps.finishedLog });
  const browserSessions = new BrowserSessions({
    driver: deps.browser.driver,
    frames: new BrowserFrameStream({
      audience: deps.browser.audience,
      channel: deps.browser.frames,
      limits: deps.browser.frameLimits,
      clock,
      logger: deps.logger,
    }),
    publisher,
    scheduler,
    desk,
    logger: deps.logger,
    health: deps.tools.health,
  });
  const agentActions = new AgentActionDesk({
    publisher,
    scheduler,
    ids,
    audience: deps.agentActionAudience ?? { connections: () => [] },
  });
  const finish = new FinishSession(
    pool,
    desk,
    publisher,
    finishedLog,
    browserSessions,
    fs,
    agentActions,
    deps.authHealth,
  );
  const requestPermission = new RequestPermission({ desk, publisher, clock, scheduler, ids });
  const runBrowserTool = new RunBrowserTool({
    sessions: browserSessions,
    requestPermission,
    publisher,
    clock,
  });
  const usage = new TrackClaudeUsage({
    publisher,
    clock,
    scheduler,
    logger: deps.logger,
    ...(deps.usageSource ? { source: deps.usageSource } : {}),
  });
  const handleMessage = new HandleSessionMessage(publisher, desk, finish, fs, usage);
  const interruptAgent = new InterruptAgent(pool, runs, finish, publisher);
  const sessions = new RunSession({
    launcher,
    fs,
    publisher,
    pool,
    runs,
    finish,
    handleMessage,
    requestPermission,
    browser: { sessions: browserSessions, run: runBrowserTool },
    agentActions,
    ...(deps.connectors === undefined ? {} : { connectors: deps.connectors }),
    ...(deps.connectorTrust === undefined ? {} : { connectorTrust: deps.connectorTrust }),
    workspaceRoot: deps.workspaceRoot,
    ...(deps.skills ? { skills: new DiscoverWorkspaceSkills(deps.skills) } : {}),
    logger: deps.logger,
  });
  const admission = { fs, pool, sessions, tools: deps.tools, workspaceRoot: deps.workspaceRoot };
  return {
    assignTask: new AssignTask({ ...admission, publisher }),
    pauseTask: new PauseTask(pool, runs, desk, agentActions, browserSessions, scheduler),
    resumeTask: new ResumeTask(admission),
    interruptAgent,
    sendTaskMessage: new SendTaskMessage(pool, runs, publisher),
    respondToPermission: new RespondToPermission(desk),
    replayPendingPermissions: new ReplayPendingPermissions(desk),
    agentActions,
    snapshotSessions: new SnapshotSessions(pool, finishedLog),
    shutdown: new Shutdown(pool, runs, interruptAgent, scheduler),
    usage,
    stopBrowser: new StopBrowser(browserSessions),
    watchBrowser: new WatchBrowser(browserSessions, deps.browser.audience),
    unwatchBrowser: new UnwatchBrowser(deps.browser.audience, browserSessions),
    releaseBrowserWatcher: new ReleaseBrowserWatcher(deps.browser.audience, browserSessions),
    takeOverBrowser: new TakeOverBrowser(browserSessions),
    resumeBrowser: new ResumeBrowser(browserSessions),
    get activeCount() {
      return pool.activeCount;
    },
    get pausedCount() {
      return pool.pausedCount;
    },
    get stoppingCount() {
      return pool.stoppingCount;
    },
    get runningCount() {
      return runs.count;
    },
  };
}
