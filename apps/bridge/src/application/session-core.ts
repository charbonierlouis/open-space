import { FinishedTaskLog } from "../domain/sessions/finished-task-log";
import { SessionPool } from "../domain/sessions/session-pool";
import { AssignTask } from "./assign-task";
import { FinishSession } from "./finish-session";
import { HandleSessionMessage } from "./handle-session-message";
import { InterruptAgent } from "./interrupt-agent";
import { PendingPermissionDesk } from "./pending-permission-desk";
import type { AgentSessionLauncher } from "./ports/agent-session-launcher";
import type { Clock } from "./ports/clock";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { IdGenerator } from "./ports/id-generator";
import type { Scheduler } from "./ports/scheduler";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { ReplayPendingPermissions } from "./replay-pending-permissions";
import { RequestPermission } from "./request-permission";
import { RespondToPermission } from "./respond-to-permission";
import { SessionRuns } from "./session-runs";
import { SnapshotSessions } from "./snapshot-sessions";
import type { SessionToolsPort } from "./tool-core";
import { Shutdown } from "./shutdown";

export interface SessionCoreDeps {
  launcher: AgentSessionLauncher;
  /** Outils reliés (#117). */
  tools: SessionToolsPort;
  fs: WorkspaceFileSystem;
  clock: Clock;
  scheduler: Scheduler;
  ids: IdGenerator;
  publisher: DomainEventPublisher;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
  /** Nombre maximal de sessions simultanées. */
  maxConcurrentAgents: number;
  /** Bornes du journal des fins rejouées à une connexion tardive (nombre, durée en ms). */
  finishedLog: { maxEntries: number; retentionMs: number };
}

/** Cas d'usage du contexte « Sessions d'agents » câblés autour d'un état partagé (pool, demandes, boucles). */
export interface SessionCore {
  assignTask: AssignTask;
  interruptAgent: InterruptAgent;
  respondToPermission: RespondToPermission;
  replayPendingPermissions: ReplayPendingPermissions;
  snapshotSessions: SnapshotSessions;
  shutdown: Shutdown;
  /** Nombre de sessions actives. */
  readonly activeCount: number;
  /** Nombre de boucles de lecture réellement actives (inclut les sessions interrompues pas encore arrêtées). */
  readonly runningCount: number;
}

export function createSessionCore(deps: SessionCoreDeps): SessionCore {
  const { launcher, fs, clock, scheduler, ids, publisher } = deps;
  const pool = new SessionPool(deps.maxConcurrentAgents);
  const desk = new PendingPermissionDesk();
  const runs = new SessionRuns(pool);
  const finishedLog = new FinishedTaskLog({ now: () => clock.now(), ...deps.finishedLog });
  const finish = new FinishSession(pool, desk, publisher, finishedLog);
  const requestPermission = new RequestPermission({ desk, publisher, clock, scheduler, ids });
  const handleMessage = new HandleSessionMessage(publisher, desk, finish);
  const interruptAgent = new InterruptAgent(pool, runs, finish, publisher);
  return {
    assignTask: new AssignTask({
      launcher,
      fs,
      publisher,
      pool,
      runs,
      finish,
      handleMessage,
      requestPermission,
      tools: deps.tools,
      workspaceRoot: deps.workspaceRoot,
    }),
    interruptAgent,
    respondToPermission: new RespondToPermission(desk),
    replayPendingPermissions: new ReplayPendingPermissions(desk),
    snapshotSessions: new SnapshotSessions(pool, finishedLog),
    shutdown: new Shutdown(pool, runs, interruptAgent, scheduler),
    get activeCount() {
      return pool.activeCount;
    },
    get runningCount() {
      return runs.count;
    },
  };
}
