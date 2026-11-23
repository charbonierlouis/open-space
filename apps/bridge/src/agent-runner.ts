// Façade (migration vers Clean Architecture, #25) : `AgentRunner` compose les cas d'usage de
// `application/` (sessions, permissions) avec leurs adapters et garde l'API publique d'origine, que
// `server.ts` et les tests existants utilisent. Elle disparaîtra avec le déplacement du serveur
// (étapes 6-7) : le dispatcher appellera alors les cas d'usage directement.
import type { AppCommand, BridgeEvent, Id } from "@open-space/shared";
import { MAX_PERMISSION_MESSAGE_LENGTH } from "@open-space/shared";
import type { AssignTaskCommand } from "./application/assign-task";
import type { Clock } from "./application/ports/clock";
import type { IdGenerator } from "./application/ports/id-generator";
import type { Logger } from "./application/ports/logger";
import type { Scheduler } from "./application/ports/scheduler";
import type { WorkspaceFileSystem } from "./application/ports/workspace-file-system";
import { createSessionCore, type SessionCore } from "./application/session-core";
import { describeToolUse } from "./domain/sessions/activity";
import {
  ClaudeAgentSessionLauncher,
  type QueryFn,
} from "./infrastructure/claude-sdk/claude-agent-session-launcher";
import { flattenToolResultContent } from "./infrastructure/claude-sdk/sdk-message-mapper";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import { ConsoleLogger } from "./infrastructure/system/console-logger";
import { CryptoIdGenerator } from "./infrastructure/system/crypto-id-generator";
import { NodeScheduler } from "./infrastructure/system/node-scheduler";
import { SystemClock } from "./infrastructure/system/system-clock";
import { BridgeEventPublisher } from "./interface/ws/bridge-event-publisher";
import { toBridgeEvent } from "./interface/ws/event-mapper";
import { permissionTitleOf } from "./permission-text";
import { truncate } from "./truncate";

export type { QueryFn };

export type TaskAssignCommand = Extract<AppCommand, { type: "task.assign" }>;

export interface AgentRunnerOptions {
  /** Racine autorisée des dossiers de travail (déjà résolue par `resolveWorkspaceRoot`). */
  workspaceRoot: string;
  /** Nombre maximal de sessions simultanées. */
  maxConcurrentAgents: number;
  /** Reçoit chaque événement à diffuser (le runner ne connaît pas le WebSocket). */
  emit: (event: BridgeEvent) => void;
  /** `query()` du SDK par défaut. */
  queryFn?: QueryFn;
  /** Ports techniques (adapters Node par défaut) : injectables pour tester sans disque ni minuteries. */
  fs?: WorkspaceFileSystem;
  clock?: Clock;
  scheduler?: Scheduler;
  ids?: IdGenerator;
  logger?: Logger;
}

/** Titre français d'une ligne pour une demande de permission (tronqué à `MAX_PERMISSION_TITLE_LENGTH`). */
export function permissionTitle(tool: string, input: Record<string, unknown>): string {
  return permissionTitleOf(tool, input).value;
}

// Règles déplacées (domaine, adapter SDK), réexportées pour les appelants existants.
export { describeToolUse, flattenToolResultContent };

/** Traduction du DTO `task.assign` (non fiable, déjà validé) en commande du cœur. */
function toAssignTaskCommand(command: TaskAssignCommand): AssignTaskCommand {
  const { taskId, agent, workingDirectory, prompt } = command;
  return {
    taskId,
    prompt,
    spec: {
      agentId: agent.id,
      systemPrompt: agent.systemPrompt,
      model: agent.model,
      allowedTools: agent.allowedTools,
      toolApproval: agent.toolApproval,
      workingDirectory,
    },
  };
}

/**
 * Pilote les sessions Claude Code des agents. Une session = une tâche d'un agent ; les sessions
 * survivent aux déconnexions WebSocket (les événements sont simplement émis vers `emit`).
 */
export class AgentRunner {
  private readonly core: SessionCore;

  constructor(options: AgentRunnerOptions) {
    const logger = options.logger ?? new ConsoleLogger();
    this.core = createSessionCore({
      launcher: new ClaudeAgentSessionLauncher(options.queryFn),
      fs: options.fs ?? new NodeWorkspaceFileSystem(),
      clock: options.clock ?? new SystemClock(),
      scheduler: options.scheduler ?? new NodeScheduler(),
      ids: options.ids ?? new CryptoIdGenerator(),
      publisher: new BridgeEventPublisher(options.emit, logger),
      workspaceRoot: options.workspaceRoot,
      maxConcurrentAgents: options.maxConcurrentAgents,
    });
  }

  /** Nombre de sessions actives. */
  get activeCount(): number {
    return this.core.activeCount;
  }

  /** Nombre de boucles de lecture réellement actives (inclut celles interrompues pas encore arrêtées). */
  get runningCount(): number {
    return this.core.runningCount;
  }

  /**
   * Traite un `task.assign` : vérifie dans l'ordre task_already_running, agent_busy,
   * capacity_reached puis le dossier de travail ; sinon démarre la session.
   */
  assign(command: TaskAssignCommand): void {
    this.core.assignTask.execute(toAssignTaskCommand(command));
  }

  /** Interrompt la tâche en cours d'un agent ; `error` si l'agent n'a pas de tâche. */
  interrupt(agentId: Id): void {
    this.core.interruptAgent.execute(agentId);
  }

  /**
   * Interrompt toutes les sessions (arrêt du bridge) et attend la fin des boucles de lecture, au
   * plus `timeoutMs`. Les nouveaux `task.assign` sont refusés dès l'appel.
   */
  shutdown(timeoutMs = 5000): Promise<void> {
    return this.core.shutdown.execute(timeoutMs);
  }

  /** Demandes de permission en attente (à réémettre à une connexion qui vient de s'authentifier). */
  pendingPermissionRequests(): BridgeEvent[] {
    return this.replay().filter((e) => e.type === "permission.request");
  }

  /**
   * Un `agent.status` `waiting_permission` par agent ayant des demandes en attente (`detail` = titre
   * de la dernière demande), à réémettre avec `pendingPermissionRequests()` à une nouvelle connexion.
   */
  pendingPermissionStatuses(): BridgeEvent[] {
    return this.replay().filter((e) => e.type === "agent.status");
  }

  /**
   * Réponse de l'utilisateur à une demande. `false` si elle est inconnue ou déjà résolue (y compris
   * par la fin de la tâche) : la première réponse l'emporte. `message` est coupé à
   * `MAX_PERMISSION_MESSAGE_LENGTH` (limite de transport).
   */
  respond(requestId: Id, allow: boolean, message?: string): boolean {
    const reason = message ? truncate(message, MAX_PERMISSION_MESSAGE_LENGTH).value : undefined;
    return this.core.respondToPermission.execute(requestId, allow, reason);
  }

  private replay(): BridgeEvent[] {
    const events: BridgeEvent[] = [];
    this.core.replayPendingPermissions.execute({
      publish: (event) => events.push(toBridgeEvent(event)),
    });
    return events;
  }
}
