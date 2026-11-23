import {
  query,
  type CanUseTool,
  type PermissionResult,
  type Options,
  type Query,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  MAX_PERMISSION_MESSAGE_LENGTH,
  PERMISSION_TIMEOUT_MS,
  type PermissionOutcome,
} from "@open-space/shared";
import type {
  AgentActivity,
  AgentSessionConfig,
  AppCommand,
  BridgeEvent,
  Id,
  TaskFailureReason,
  TaskRejectionReason,
  TaskUsage,
} from "@open-space/shared";
import type { Clock } from "./application/ports/clock";
import type { IdGenerator } from "./application/ports/id-generator";
import type { Logger } from "./application/ports/logger";
import type { Scheduler } from "./application/ports/scheduler";
import type { WorkspaceFileSystem } from "./application/ports/workspace-file-system";
import { resolveWorkingDirectory } from "./application/resolve-working-directory";
import { describeToolUse } from "./domain/sessions/activity";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";
import { ConsoleLogger } from "./infrastructure/system/console-logger";
import { CryptoIdGenerator } from "./infrastructure/system/crypto-id-generator";
import { NodeScheduler } from "./infrastructure/system/node-scheduler";
import { SystemClock } from "./infrastructure/system/system-clock";
import { permissionDetail, permissionTitleOf } from "./permission-text";
import { truncate, truncateDeep } from "./truncate";
import { autoApprovedTools, buildToolGuardHook } from "./tool-guard";

/** Signature de `query()` du SDK : injectable pour simuler le SDK dans les tests. */
export type QueryFn = (params: { prompt: string; options?: Options }) => Query;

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

interface Session {
  agentId: Id;
  taskId: Id;
  abort: AbortController;
  /** Passe à `true` dès que l'événement final de la tâche a été émis (un seul par tâche). */
  finished: boolean;
}

/** Demande de permission en attente de réponse de l'utilisateur. */
interface PendingPermission {
  session: Session;
  /** Événement émis, conservé pour être réémis à une nouvelle connexion. */
  event: Extract<BridgeEvent, { type: "permission.request" }>;
  /**
   * Résolution idempotente (la première source l'emporte : réponse, délai, annulation).
   * `message` : raison du refus transmise à l'agent (sinon message par défaut de l'issue).
   */
  settle: (outcome: PermissionOutcome, message?: string) => void;
}

const DENY_TIMEOUT_MESSAGE =
  "Pas de réponse de l'utilisateur dans le délai : action refusée. Ne réessaie pas la même action ; continue autrement ou termine en expliquant ce qui bloque.";
const DENY_CANCELLED_MESSAGE = "Demande annulée : la tâche est terminée ou interrompue.";
const DENY_DEFAULT_MESSAGE = "L'utilisateur a refusé cette action.";

/** Titre français d'une ligne pour une demande de permission (tronqué à `MAX_PERMISSION_TITLE_LENGTH`). */
export function permissionTitle(tool: string, input: Record<string, unknown>): string {
  return permissionTitleOf(tool, input).value;
}

// Activité d'un appel d'outil : règle du domaine, réexportée pour les appelants existants.
export { describeToolUse };

/** Aplatit le contenu d'un bloc `tool_result` (chaîne ou blocs) en texte. */
export function flattenToolResultContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: unknown) => {
      if (typeof block !== "object" || block === null) return "";
      const { type, text } = block as { type?: unknown; text?: unknown };
      if (type === "text" && typeof text === "string") return text;
      return typeof type === "string" ? `[${type}]` : "";
    })
    .filter((part) => part !== "")
    .join("\n");
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Pilote les sessions Claude Code des agents via le Claude Agent SDK. Une session = une tâche
 * d'un agent ; les sessions survivent aux déconnexions WebSocket (les événements sont simplement
 * émis vers `emit`).
 */
export class AgentRunner {
  private readonly sessions = new Map<Id, Session>();
  private readonly queryFn: QueryFn;
  /** Boucles de lecture réellement actives (retirées à leur fin réelle, pas à l'interruption). */
  private readonly runs = new Set<Promise<void>>();
  /**
   * Agents interrompus dont la boucle tourne encore (sous-processus pas encore arrêté, qui peut
   * encore agir). Après un résultat normal, l'agent ne fait plus rien : pas de blocage pendant la
   * simple fermeture du sous-processus.
   */
  private readonly stoppingAgents = new Map<Id, Promise<void>>();
  /** Boucle de lecture de chaque session active. */
  private readonly sessionRuns = new Map<Session, Promise<void>>();
  /** Demandes de permission en attente, par `requestId`. */
  private readonly pending = new Map<Id, PendingPermission>();
  private closing = false;
  private readonly fs: WorkspaceFileSystem;
  private readonly clock: Clock;
  private readonly scheduler: Scheduler;
  private readonly ids: IdGenerator;
  private readonly logger: Logger;

  constructor(private readonly options: AgentRunnerOptions) {
    this.queryFn = options.queryFn ?? ((params) => query(params));
    this.fs = options.fs ?? new NodeWorkspaceFileSystem();
    this.clock = options.clock ?? new SystemClock();
    this.scheduler = options.scheduler ?? new NodeScheduler();
    this.ids = options.ids ?? new CryptoIdGenerator();
    this.logger = options.logger ?? new ConsoleLogger();
  }

  /** Nombre de sessions actives. */
  get activeCount(): number {
    return this.sessions.size;
  }

  /** Nombre de boucles de lecture réellement actives (inclut celles interrompues pas encore arrêtées). */
  get runningCount(): number {
    return this.runs.size;
  }

  /**
   * Traite un `task.assign` : vérifie dans l'ordre task_already_running, agent_busy,
   * capacity_reached puis le dossier de travail ; sinon démarre la session.
   */
  assign(command: TaskAssignCommand): void {
    const { taskId, agent, workingDirectory, prompt } = command;
    const reject = (reason: TaskRejectionReason, message: string) =>
      this.emit({ type: "task.rejected", taskId, agentId: agent.id, reason, message });

    if (this.closing) return reject("capacity_reached", "bridge en cours d'arrêt");

    for (const session of this.sessions.values()) {
      if (session.taskId === taskId) {
        return reject("task_already_running", `la tâche ${taskId} est déjà en cours`);
      }
    }
    if (this.sessions.has(agent.id)) {
      return reject("agent_busy", `l'agent ${agent.id} exécute déjà une tâche`);
    }
    if (this.stoppingAgents.has(agent.id)) {
      // Tâche interrompue mais sous-processus pas encore arrêté : pas deux sessions du même agent.
      return reject("agent_busy", `l'agent ${agent.id} termine encore sa tâche précédente`);
    }
    // Compte les sessions actives et les sessions interrompues pas encore arrêtées (leur
    // sous-processus peut encore tourner) ; pas celles qui se ferment après un résultat normal.
    if (this.sessions.size + this.stoppingAgents.size >= this.options.maxConcurrentAgents) {
      return reject(
        "capacity_reached",
        `limite de ${this.options.maxConcurrentAgents} agent(s) simultané(s) atteinte`,
      );
    }
    const cwd = resolveWorkingDirectory(this.fs, this.options.workspaceRoot, workingDirectory);
    if (!cwd.ok) return reject("invalid_working_directory", cwd.message);

    const session: Session = {
      agentId: agent.id,
      taskId,
      abort: new AbortController(),
      finished: false,
    };
    this.sessions.set(agent.id, session);
    this.emit({ type: "task.started", taskId, agentId: agent.id });
    this.emit({ type: "agent.status", agentId: agent.id, activity: "thinking", taskId });

    const run = this.run(session, agent, cwd.path, prompt).finally(() => {
      this.runs.delete(run);
      this.sessionRuns.delete(session);
      if (this.stoppingAgents.get(agent.id) === run) this.stoppingAgents.delete(agent.id);
    });
    this.runs.add(run);
    this.sessionRuns.set(session, run);
  }

  /** Interrompt la tâche en cours d'un agent ; `error` si l'agent n'a pas de tâche. */
  interrupt(agentId: Id): void {
    const session = this.sessions.get(agentId);
    if (!session || session.finished) {
      this.emit({
        type: "error",
        message: `l'agent ${agentId} n'a aucune tâche en cours`,
        agentId,
      });
      return;
    }
    this.finish(session, [
      {
        type: "task.failed",
        taskId: session.taskId,
        agentId,
        reason: "interrupted",
        message: "tâche interrompue",
      },
      { type: "agent.status", agentId, activity: "idle" },
    ]);
    // Tant que la boucle n'est pas réellement arrêtée, l'agent reste occupé et compte dans la limite.
    const run = this.sessionRuns.get(session);
    if (run) this.stoppingAgents.set(agentId, run);
    // Le SDK arrête la requête et nettoie le sous-processus Claude Code.
    session.abort.abort();
  }

  /**
   * Interrompt toutes les sessions (arrêt du bridge) et attend la fin des boucles de lecture, au
   * plus `timeoutMs` (un sous-processus récalcitrant ne doit pas bloquer l'arrêt). Les nouveaux
   * `task.assign` sont refusés dès l'appel.
   */
  async shutdown(timeoutMs = 5000): Promise<void> {
    this.closing = true;
    for (const agentId of [...this.sessions.keys()]) this.interrupt(agentId);
    let cancelTimeout: (() => void) | undefined;
    const timeout = new Promise<void>((resolve) => {
      cancelTimeout = this.scheduler.schedule(timeoutMs, resolve);
    });
    try {
      await Promise.race([Promise.allSettled([...this.runs]), timeout]);
    } finally {
      cancelTimeout?.();
    }
  }

  /** Demandes de permission en attente (à réémettre à une connexion qui vient de s'authentifier). */
  pendingPermissionRequests(): BridgeEvent[] {
    return [...this.pending.values()].map((p) => p.event);
  }

  /**
   * Un `agent.status` `waiting_permission` par agent ayant des demandes en attente (`detail` = titre
   * de la dernière demande), à réémettre avec `pendingPermissionRequests()` à une nouvelle connexion.
   */
  pendingPermissionStatuses(): BridgeEvent[] {
    const last = new Map<Id, PendingPermission["event"]>();
    for (const { event } of this.pending.values()) last.set(event.agentId, event);
    return [...last.values()].map((event) => ({
      type: "agent.status",
      agentId: event.agentId,
      activity: "waiting_permission",
      detail: event.title,
      taskId: event.taskId,
    }));
  }

  /**
   * Réponse de l'utilisateur à une demande. `false` si elle est inconnue ou déjà résolue (y compris
   * par la fin de la tâche) : la première réponse l'emporte.
   */
  respond(requestId: Id, allow: boolean, message?: string): boolean {
    const pending = this.pending.get(requestId);
    // `finish` vide les demandes de la session : une demande présente appartient à une session active.
    if (!pending) return false;
    const reason = message ? truncate(message, MAX_PERMISSION_MESSAGE_LENGTH).value : undefined;
    pending.settle(allow ? "allowed" : "denied", reason);
    return true;
  }

  private emit(event: BridgeEvent): void {
    try {
      this.options.emit(event);
    } catch (err) {
      this.logger.error(`Erreur lors de l'émission d'un événement : ${errorMessage(err)}`);
    }
  }

  /**
   * Termine la session : émet les événements finaux (une seule fois, grâce au drapeau `finished`)
   * puis libère le slot. Renvoie `false` si la session était déjà terminée.
   */
  private finish(session: Session, events: BridgeEvent[]): boolean {
    if (session.finished) return false;
    session.finished = true;
    if (this.sessions.get(session.agentId) === session) this.sessions.delete(session.agentId);
    // Les demandes en attente sont closes AVANT les événements de fin de tâche.
    for (const pending of [...this.pending.values()]) {
      if (pending.session === session) pending.settle("cancelled");
    }
    for (const event of events) this.emit(event);
    return true;
  }

  private fail(
    session: Session,
    reason: TaskFailureReason,
    message: string,
    usage?: TaskUsage,
  ): void {
    this.finish(session, [
      {
        type: "task.failed",
        taskId: session.taskId,
        agentId: session.agentId,
        reason,
        message: truncate(message).value,
        ...(usage ? { usage } : {}),
      },
      { type: "agent.status", agentId: session.agentId, activity: "error", taskId: session.taskId },
    ]);
  }

  /**
   * `canUseTool` d'une session : atteint pour tout outil que le hook `PreToolUse` a renvoyé en
   * `ask` (jamais `allow`). Relaie `permission.request` à l'UI et attend `permission.response`,
   * le délai `PERMISSION_TIMEOUT_MS` ou l'annulation. Ne jamais auto-approuver ici.
   */
  private buildCanUseTool(session: Session): CanUseTool {
    return (toolName, input, { signal, toolUseID, decisionReason }) => {
      if (session.finished || signal.aborted) {
        return Promise.resolve({ behavior: "deny", message: DENY_CANCELLED_MESSAGE });
      }
      const { agentId, taskId } = session;
      const requestId = this.ids.newRequestId();
      const title = permissionTitleOf(toolName, input);
      const detail = permissionDetail(toolName, input, decisionReason);
      const safeInput = truncateDeep(input);
      const event = {
        type: "permission.request",
        requestId,
        agentId,
        taskId,
        toolUseId: toolUseID,
        tool: toolName,
        title: title.value,
        ...(detail ? { detail: detail.value } : {}),
        input: safeInput.value,
        truncated: safeInput.truncated || title.truncated || (detail?.truncated ?? false),
        expiresAt: this.clock.now() + PERMISSION_TIMEOUT_MS,
      } satisfies BridgeEvent;

      return new Promise<PermissionResult>((resolve) => {
        let settled = false;
        const onAbort = () => settle("cancelled");
        // Minuterie `unref` (adapter) : une demande en attente n'empêche pas le process de se terminer.
        const cancelTimer = this.scheduler.schedule(PERMISSION_TIMEOUT_MS, () => settle("timeout"));

        const settle = (outcome: PermissionOutcome, message?: string): void => {
          if (settled) return;
          settled = true;
          cancelTimer();
          signal.removeEventListener("abort", onAbort);
          this.pending.delete(requestId);
          this.emit({ type: "permission.resolved", requestId, agentId, taskId, outcome });
          // Retour à l'activité d'avant, sauf si une autre demande de l'agent attend encore ou si
          // la tâche est terminée (les événements de fin donnent alors le statut final). Annulation
          // par le SDK seul (`signal`) : la tâche continue, l'agent redevient `thinking`.
          if (!session.finished && !this.isWaiting(session)) {
            if (outcome === "allowed") {
              const { activity, detail: text } = describeToolUse(toolName, input);
              this.status(session, activity, text);
            } else {
              this.status(session, "thinking");
            }
          }
          if (outcome === "allowed") {
            // L'entrée ORIGINALE (non tronquée) est celle qui est exécutée.
            resolve({ behavior: "allow", updatedInput: input });
          } else if (outcome === "timeout") {
            resolve({ behavior: "deny", message: DENY_TIMEOUT_MESSAGE });
          } else if (outcome === "cancelled") {
            resolve({ behavior: "deny", message: DENY_CANCELLED_MESSAGE });
          } else {
            resolve({ behavior: "deny", message: message || DENY_DEFAULT_MESSAGE });
          }
        };

        signal.addEventListener("abort", onAbort, { once: true });
        this.pending.set(requestId, { session, event, settle });
        this.status(session, "waiting_permission", title.value);
        this.emit(event);
      });
    };
  }

  private buildOptions(session: Session, agent: AgentSessionConfig, cwd: string): Options {
    const abort = session.abort;
    return {
      cwd,
      abortController: abort,
      ...(agent.model.trim() !== "" ? { model: agent.model.trim() } : {}),
      // Preset claude_code + ajout du prompt de l'agent : garde le prompt système d'origine de
      // Claude Code (qui décrit les outils et leur bon usage) tout en donnant son rôle à l'agent.
      // Un prompt personnalisé remplacerait tout et dégraderait l'usage des outils.
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        ...(agent.systemPrompt.trim() !== "" ? { append: agent.systemPrompt } : {}),
      },
      // Outils exécutés sans demande : `allowedTools`, plus la lecture seule en `auto_read_only`.
      allowedTools: autoApprovedTools(agent.allowedTools, agent.toolApproval),
      // Mode fixé explicitement : omis, le SDK retomberait sur « auto » (un classifieur pourrait
      // approuver un outil hors `allowedTools`). « default » ne contourne jamais les permissions.
      permissionMode: "default",
      // Voit tous les appels d'outils : confinement au dossier de la tâche (refus), puis `ask`
      // (donc `canUseTool` / `permission.request`) pour tout outil non auto-approuvé.
      hooks: {
        PreToolUse: [
          {
            hooks: [
              buildToolGuardHook(
                {
                  workspaceRoot: this.options.workspaceRoot,
                  cwd,
                  allowedTools: agent.allowedTools,
                  toolApproval: agent.toolApproval,
                },
                this.fs,
              ),
            ],
          },
        ],
      },
      canUseTool: this.buildCanUseTool(session),
      // [] = aucun réglage de fichier (user/project/local) : un `.claude/settings.json` du dossier
      // de travail ou de l'utilisateur ne peut ni élargir les outils autorisés ni changer le mode
      // de permission. Conséquence : pas de CLAUDE.md projet chargé ; l'authentification du compte
      // Claude local (identifiants) n'en dépend pas.
      settingSources: [],
    };
  }

  private async run(
    session: Session,
    agent: AgentSessionConfig,
    cwd: string,
    prompt: string,
  ): Promise<void> {
    let q: Query | undefined;
    try {
      q = this.queryFn({ prompt, options: this.buildOptions(session, agent, cwd) });
      for await (const message of q) {
        if (session.finished) break;
        this.handleMessage(session, message);
        // Résultat final reçu : on sort tout de suite (et on ferme la requête dans `finally`) au
        // lieu d'attendre un éventuel message suivant du SDK, qui laisserait l'agent « occupé ».
        if (session.finished) break;
      }
      this.fail(session, "execution_error", "la session s'est terminée sans résultat");
    } catch (err) {
      this.fail(session, "execution_error", errorMessage(err));
    } finally {
      try {
        q?.close();
      } catch {
        // Fermeture au mieux : le sous-processus peut déjà être terminé.
      }
    }
  }

  /** `true` si au moins une demande de permission de la session attend une réponse. */
  private isWaiting(session: Session): boolean {
    return [...this.pending.values()].some((p) => p.session === session);
  }

  private status(session: Session, activity: AgentActivity, detail?: string): void {
    this.emit({
      type: "agent.status",
      agentId: session.agentId,
      activity,
      ...(detail ? { detail } : {}),
      taskId: session.taskId,
    });
  }

  private handleMessage(session: Session, message: SDKMessage): void {
    const { agentId, taskId } = session;
    // Messages produits à l'intérieur d'un sous-agent (outil Task/Agent) : ce ne sont pas les
    // actions de l'agent lui-même, on ne les relaie pas (l'appel de l'outil Task l'est déjà).
    if (
      (message.type === "assistant" || message.type === "user") &&
      message.parent_tool_use_id !== null &&
      message.parent_tool_use_id !== undefined
    ) {
      return;
    }
    if (message.type === "assistant") {
      for (const block of message.message.content as unknown as Array<Record<string, unknown>>) {
        if (block.type === "text" && typeof block.text === "string") {
          const text = truncate(block.text);
          this.emit({
            type: "agent.message",
            agentId,
            taskId,
            text: text.value,
            truncated: text.truncated,
          });
        } else if (block.type === "tool_use" && typeof block.id === "string") {
          const tool = String(block.name);
          const input = truncateDeep(block.input);
          this.emit({
            type: "agent.tool_use",
            agentId,
            taskId,
            toolUseId: block.id,
            tool,
            input: input.value,
            truncated: input.truncated,
          });
          // Le SDK peut appeler `canUseTool` avant que ce bloc ne soit traité : tant qu'une demande
          // attend, `waiting_permission` ne doit pas être écrasé.
          if (!this.isWaiting(session)) {
            const { activity, detail } = describeToolUse(tool, block.input);
            this.status(session, activity, detail);
          }
        }
        // Les blocs `thinking` ne sont volontairement pas transmis.
      }
    } else if (message.type === "user") {
      const content: unknown = message.message.content;
      if (!Array.isArray(content)) return;
      let sawResult = false;
      for (const block of content as Array<Record<string, unknown>>) {
        if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
        sawResult = true;
        const text = truncate(flattenToolResultContent(block.content));
        this.emit({
          type: "agent.tool_result",
          agentId,
          taskId,
          toolUseId: block.tool_use_id,
          isError: block.is_error === true,
          content: text.value,
          truncated: text.truncated,
        });
      }
      if (sawResult && !this.isWaiting(session)) this.status(session, "thinking");
    } else if (message.type === "result") {
      const usage: TaskUsage = {
        inputTokens: message.usage?.input_tokens ?? 0,
        outputTokens: message.usage?.output_tokens ?? 0,
        cacheReadInputTokens: message.usage?.cache_read_input_tokens ?? 0,
        cacheCreationInputTokens: message.usage?.cache_creation_input_tokens ?? 0,
        costUsd: message.total_cost_usd ?? 0,
        durationMs: message.duration_ms ?? 0,
        numTurns: message.num_turns ?? 0,
      };
      if (message.subtype === "success" && !message.is_error) {
        const result = truncate(message.result);
        this.finish(session, [
          {
            type: "task.completed",
            taskId,
            agentId,
            result: result.value,
            truncated: result.truncated,
            usage,
          },
          { type: "agent.status", agentId, activity: "done", taskId },
        ]);
      } else if (message.subtype === "error_max_turns") {
        this.fail(session, "max_turns", "nombre maximal de tours atteint", usage);
      } else {
        const detail =
          message.subtype === "success"
            ? message.result
            : message.errors?.join(" ; ") || message.subtype;
        this.fail(session, "execution_error", detail || "erreur d'exécution", usage);
      }
    }
  }
}
