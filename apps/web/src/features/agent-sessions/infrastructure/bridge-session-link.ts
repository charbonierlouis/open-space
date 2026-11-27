import {
  MAX_ACTIVITY_DETAIL_LENGTH,
  MAX_EVENT_TEXT_LENGTH,
  MAX_PERMISSION_TITLE_LENGTH,
} from "@open-space/shared/contracts";
import type { AgentActivity, PermissionOutcome } from "@open-space/shared/domain";
import type { SessionLink } from "../application/ports";
import type { SessionCommand } from "../domain/session-commands";
import type { RunningSession, SessionEvent } from "../domain/session-events";

/** Message du canal : enveloppe seulement, le contenu est revalidé ici (jamais supposé conforme). */
export interface ChannelMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * Forme structurelle du canal vers le bridge (celui du contexte `bridge-connection`) : déclarée ici
 * pour que les contextes restent étanches ; la composition les raccorde.
 */
export interface ChannelLike {
  subscribe(
    listener: (signal: { type: "message"; message: ChannelMessage } | { type: "unlinked" }) => void,
  ): () => void;
  post(message: ChannelMessage): boolean;
}

/** Au plus ce nombre de sessions retenues dans un snapshot (le bridge en envoie au plus `capacity`). */
const MAX_RUNNING_SESSIONS = 50;
const MAX_ID_LENGTH = 200;

const ACTIVITIES: ReadonlySet<string> = new Set<AgentActivity>([
  "idle",
  "thinking",
  "reading",
  "editing",
  "running_command",
  "waiting_permission",
  "done",
  "error",
]);
const OUTCOMES: ReadonlySet<string> = new Set<PermissionOutcome>([
  "allowed",
  "denied",
  "timeout",
  "cancelled",
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;
const cut = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);

function toStatus(m: ChannelMessage): SessionEvent | null {
  const agentId = id(m.agentId);
  if (agentId === null || typeof m.activity !== "string" || !ACTIVITIES.has(m.activity))
    return null;
  if (m.detail !== undefined && typeof m.detail !== "string") return null;
  if (m.taskId !== undefined && id(m.taskId) === null) return null;
  return {
    type: "status",
    agentId,
    activity: m.activity as AgentActivity,
    ...(m.detail !== undefined
      ? { detail: cut(m.detail as string, MAX_ACTIVITY_DETAIL_LENGTH) }
      : {}),
    ...(m.taskId !== undefined ? { taskId: m.taskId as string } : {}),
  };
}

function toTool(m: ChannelMessage): SessionEvent | null {
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  const toolUseId = id(m.toolUseId);
  const tool = id(m.tool);
  if (!agentId || !taskId || !toolUseId || !tool) return null;
  return { type: "tool", agentId, taskId, toolUseId, tool, input: m.input };
}

function toMessage(m: ChannelMessage): SessionEvent | null {
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  if (!agentId || !taskId || typeof m.text !== "string") return null;
  return { type: "message", agentId, taskId, text: cut(m.text, MAX_EVENT_TEXT_LENGTH) };
}

function toPermissionRequest(m: ChannelMessage): SessionEvent | null {
  const requestId = id(m.requestId);
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  const toolUseId = id(m.toolUseId);
  const tool = id(m.tool);
  if (!requestId || !agentId || !taskId || !toolUseId || !tool) return null;
  if (typeof m.title !== "string" || typeof m.truncated !== "boolean") return null;
  if (typeof m.expiresAt !== "number" || !Number.isFinite(m.expiresAt)) return null;
  if (m.detail !== undefined && typeof m.detail !== "string") return null;
  const title = cut(m.title, MAX_PERMISSION_TITLE_LENGTH);
  const detail =
    m.detail === undefined ? undefined : cut(m.detail as string, MAX_EVENT_TEXT_LENGTH);
  return {
    type: "permission_requested",
    request: {
      requestId,
      agentId,
      taskId,
      toolUseId,
      tool,
      title,
      ...(detail !== undefined ? { detail } : {}),
      input: m.input,
      // Un texte coupé ici l'est aussi pour l'utilisateur : il doit le savoir avant d'accepter.
      truncated: m.truncated || title.length !== m.title.length || detail !== m.detail,
      expiresAt: m.expiresAt,
    },
  };
}

function toPermissionResolved(m: ChannelMessage): SessionEvent | null {
  const requestId = id(m.requestId);
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  if (!requestId || !agentId || !taskId) return null;
  if (typeof m.outcome !== "string" || !OUTCOMES.has(m.outcome)) return null;
  return {
    type: "permission_resolved",
    requestId,
    agentId,
    taskId,
    outcome: m.outcome as PermissionOutcome,
  };
}

function toFinished(m: ChannelMessage, outcome: "completed" | "failed"): SessionEvent | null {
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  return agentId && taskId ? { type: "task_finished", agentId, taskId, outcome } : null;
}

function toRunning(entry: unknown): RunningSession | null {
  if (!isObject(entry)) return null;
  const agentId = id(entry.agentId);
  const taskId = id(entry.taskId);
  if (!agentId || !taskId) return null;
  if (typeof entry.activity !== "string" || !ACTIVITIES.has(entry.activity)) return null;
  if (entry.detail !== undefined && typeof entry.detail !== "string") return null;
  return {
    agentId,
    taskId,
    activity: entry.activity as AgentActivity,
    ...(entry.detail !== undefined
      ? { detail: cut(entry.detail, MAX_ACTIVITY_DETAIL_LENGTH) }
      : {}),
  };
}

function toSnapshot(m: ChannelMessage): SessionEvent | null {
  const capacity = m.capacity;
  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1) return null;
  if (!Array.isArray(m.running)) return null;
  const running = m.running
    .slice(0, MAX_RUNNING_SESSIONS)
    .map(toRunning)
    .filter((session): session is RunningSession => session !== null);
  return { type: "snapshot", snapshot: { capacity, running } };
}

/** Message du bridge (DTO) → événement de session ; `null` si invalide ou sans rapport avec les sessions. */
export function toSessionEvent(m: ChannelMessage): SessionEvent | null {
  switch (m.type) {
    case "agent.status":
      return toStatus(m);
    case "agent.tool_use":
      return toTool(m);
    case "agent.message":
      return toMessage(m);
    case "permission.request":
      return toPermissionRequest(m);
    case "permission.resolved":
      return toPermissionResolved(m);
    case "task.completed":
      return toFinished(m, "completed");
    case "task.failed":
      return toFinished(m, "failed");
    case "bridge.snapshot":
      return toSnapshot(m);
    default:
      return null;
  }
}

/** Commande de session → message du protocole. */
export function toChannelMessage(command: SessionCommand): ChannelMessage {
  switch (command.type) {
    case "InterruptAgent":
      return { type: "agent.interrupt", agentId: command.agentId };
    case "AnswerPermission":
      return {
        type: "permission.response",
        requestId: command.requestId,
        allow: command.allow,
        ...(command.message !== undefined ? { message: command.message } : {}),
      };
  }
}

/** Couche anti-corruption : les sessions des agents, vues à travers le canal vers le bridge. */
export class BridgeSessionLink implements SessionLink {
  constructor(private readonly channel: ChannelLike) {}

  subscribe(listener: (event: SessionEvent) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      const event = toSessionEvent(signal.message);
      if (event) listener(event);
    });
  }

  send(command: SessionCommand): boolean {
    return this.channel.post(toChannelMessage(command));
  }
}
