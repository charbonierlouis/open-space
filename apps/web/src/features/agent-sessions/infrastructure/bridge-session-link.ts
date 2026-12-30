import {
  MAX_ACTIVITY_DETAIL_LENGTH,
  MAX_BROWSER_ACTION_MESSAGE_LENGTH,
  MAX_BROWSER_ACTION_TARGET_LENGTH,
  MAX_BROWSER_FRAME_DATA_LENGTH,
  MAX_BROWSER_FRAME_HEIGHT,
  MAX_BROWSER_FRAME_WIDTH,
  MAX_BROWSER_URL_LENGTH,
  MAX_EVENT_TEXT_LENGTH,
  MAX_PERMISSION_TITLE_LENGTH,
} from "@open-space/shared/contracts";
import {
  BROWSER_ACTION_KINDS,
  BROWSER_ACTION_OUTCOMES,
  BROWSER_SENSITIVE_REASONS,
  BROWSER_SESSION_STATES,
  MAX_TASK_MESSAGE_LENGTH,
  type AgentActivity,
  type BrowserActionKind,
  type BrowserActionOutcome,
  type BrowserSensitiveReason,
  type BrowserSessionState,
  type PermissionOutcome,
  type TaskControlRejectionReason,
  type TaskMessageRejectionReason,
} from "@open-space/shared/domain";
import type { SessionLink } from "../application/ports";
import type { SessionCommand } from "../domain/session-commands";
import type {
  BrowserAction,
  PausedSession,
  RunningSession,
  SessionEvent,
} from "../domain/session-events";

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
/** Une tâche en pause (#423) ne prend pas de place : leur nombre peut dépasser la capacité. */
const MAX_PAUSED_SESSIONS = 200;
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
  const attemptId = id(entry.attemptId);
  return {
    agentId,
    taskId,
    ...(attemptId !== null ? { attemptId } : {}),
    activity: entry.activity as AgentActivity,
    ...(entry.detail !== undefined
      ? { detail: cut(entry.detail, MAX_ACTIVITY_DETAIL_LENGTH) }
      : {}),
  };
}

function toPausedSession(entry: unknown): PausedSession | null {
  if (!isObject(entry)) return null;
  const agentId = id(entry.agentId);
  const taskId = id(entry.taskId);
  const attemptId = id(entry.attemptId);
  return agentId && taskId && attemptId ? { agentId, taskId, attemptId } : null;
}

const CONTROL_REJECTIONS = [
  "task_finished",
  "attempt_mismatch",
  "not_paused",
  "capacity_reached",
  "agent_mismatch",
  "project_changed",
] as const satisfies readonly TaskControlRejectionReason[];

function toControlRejected(m: ChannelMessage): SessionEvent | null {
  const taskId = id(m.taskId);
  if (!taskId || (m.command !== "pause" && m.command !== "resume")) return null;
  return isIn<TaskControlRejectionReason>(CONTROL_REJECTIONS, m.reason)
    ? { type: "task_control_rejected", command: m.command, taskId, reason: m.reason }
    : null;
}

function toSnapshot(m: ChannelMessage): SessionEvent | null {
  const capacity = m.capacity;
  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1) return null;
  if (!Array.isArray(m.running)) return null;
  const running = m.running
    .slice(0, MAX_RUNNING_SESSIONS)
    .map(toRunning)
    .filter((session): session is RunningSession => session !== null);
  const paused = (Array.isArray(m.paused) ? m.paused : [])
    .slice(0, MAX_PAUSED_SESSIONS)
    .map(toPausedSession)
    .filter((session): session is PausedSession => session !== null);
  return {
    type: "snapshot",
    snapshot: { capacity, running, ...(paused.length > 0 ? { paused } : {}) },
  };
}

/** Borne haute de la longueur d'une saisie journalisée (valeur d'affichage seulement). */
const MAX_TYPED_LENGTH = 100_000;
const isTypedLength = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_TYPED_LENGTH;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const inRange = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;
const isIn = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (list as readonly string[]).includes(value);
const optionalText = (value: unknown, max: number): string | undefined | null =>
  value === undefined ? undefined : typeof value === "string" ? cut(value, max) : null;

function toBrowserFrame(m: ChannelMessage): SessionEvent | null {
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  if (!agentId || !taskId) return null;
  if (typeof m.seq !== "number" || !Number.isFinite(m.seq)) return null;
  // Le JPEG n'est jamais interprété : seulement du base64 borné, affiché comme image.
  if (typeof m.data !== "string" || m.data.length > MAX_BROWSER_FRAME_DATA_LENGTH) return null;
  if (!BASE64.test(m.data)) return null;
  if (!inRange(m.width, MAX_BROWSER_FRAME_WIDTH) || !inRange(m.height, MAX_BROWSER_FRAME_HEIGHT))
    return null;
  if (typeof m.url !== "string" || typeof m.timestamp !== "number") return null;
  return {
    type: "browser_frame",
    agentId,
    taskId,
    frame: {
      seq: m.seq,
      data: m.data,
      width: m.width,
      height: m.height,
      url: cut(m.url, MAX_BROWSER_URL_LENGTH),
      at: m.timestamp,
    },
  };
}

function toBrowserAction(m: ChannelMessage): SessionEvent | null {
  const agentId = id(m.agentId);
  const taskId = id(m.taskId);
  const actionId = id(m.actionId);
  if (!agentId || !taskId || !actionId) return null;
  if (!isIn<BrowserActionKind>(BROWSER_ACTION_KINDS, m.kind)) return null;
  if (!isIn<BrowserActionOutcome>(BROWSER_ACTION_OUTCOMES, m.outcome)) return null;
  if (
    m.sensitive !== undefined &&
    !isIn<BrowserSensitiveReason>(BROWSER_SENSITIVE_REASONS, m.sensitive)
  )
    return null;
  if (typeof m.url !== "string" || typeof m.timestamp !== "number") return null;
  const target = optionalText(m.target, MAX_BROWSER_ACTION_TARGET_LENGTH);
  const message = optionalText(m.message, MAX_BROWSER_ACTION_MESSAGE_LENGTH);
  if (target === null || message === null) return null;
  if (m.typedLength !== undefined && !isTypedLength(m.typedLength)) return null;
  if (m.requestId !== undefined && id(m.requestId) === null) return null;
  const action: BrowserAction = {
    actionId,
    kind: m.kind,
    url: cut(m.url, MAX_BROWSER_URL_LENGTH),
    outcome: m.outcome,
    at: m.timestamp,
    ...(target !== undefined ? { target } : {}),
    ...(m.sensitive !== undefined ? { sensitive: m.sensitive } : {}),
    ...(m.typedLength !== undefined ? { typedLength: m.typedLength as number } : {}),
    ...(m.requestId !== undefined ? { requestId: m.requestId as string } : {}),
    ...(message !== undefined ? { message } : {}),
  };
  return { type: "browser_action", agentId, taskId, action };
}

function toBrowserState(m: ChannelMessage): SessionEvent | null {
  const agentId = id(m.agentId);
  if (!agentId || !isIn<BrowserSessionState>(BROWSER_SESSION_STATES, m.state)) return null;
  if (m.taskId !== undefined && id(m.taskId) === null) return null;
  const url = optionalText(m.url, MAX_BROWSER_URL_LENGTH);
  const message = optionalText(m.message, MAX_BROWSER_ACTION_MESSAGE_LENGTH);
  if (url === null || message === null) return null;
  return {
    type: "browser_state",
    agentId,
    state: m.state,
    ...(m.taskId !== undefined ? { taskId: m.taskId as string } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(message !== undefined ? { message } : {}),
  };
}

const MESSAGE_REJECTIONS = ["task_finished", "attempt_mismatch", "too_many_pending"] as const;

function toTaskMessage(m: ChannelMessage): SessionEvent | null {
  const taskId = id(m.taskId);
  const messageId = id(m.messageId);
  if (!taskId || !messageId) return null;
  const base = { type: "task_message", taskId, messageId } as const;
  if (m.status === "rejected") {
    return isIn<TaskMessageRejectionReason>(MESSAGE_REJECTIONS, m.reason)
      ? { ...base, status: "rejected", reason: m.reason }
      : null;
  }
  const agentId = id(m.agentId);
  if (!agentId) return null;
  if (m.status === "read") return { ...base, status: "read", agentId };
  if (m.status !== "sent" || typeof m.text !== "string") return null;
  return { ...base, status: "sent", agentId, text: cut(m.text, MAX_TASK_MESSAGE_LENGTH) };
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
    case "task.started": {
      const taskId = id(m.taskId);
      const attemptId = id(m.attemptId);
      return taskId && attemptId ? { type: "task_started", taskId, attemptId } : null;
    }
    case "task.paused": {
      const session = toPausedSession(m);
      return session && { type: "task_paused", ...session };
    }
    case "task.resumed": {
      const session = toPausedSession(m);
      return session && { type: "task_resumed", ...session };
    }
    case "task.control_rejected":
      return toControlRejected(m);
    case "task.message_status":
      return toTaskMessage(m);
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
    case "browser.frame":
      return toBrowserFrame(m);
    case "browser.action":
      return toBrowserAction(m);
    case "browser.state":
      return toBrowserState(m);
    default:
      return null;
  }
}

/** Commande de session → message du protocole. */
export function toChannelMessage(command: SessionCommand): ChannelMessage {
  switch (command.type) {
    case "InterruptAgent":
      return { type: "agent.interrupt", agentId: command.agentId };
    case "SendTaskMessage": {
      const { taskId, attemptId, messageId, text } = command;
      return { type: "task.message", taskId, attemptId, messageId, text };
    }
    case "PauseTask":
      return { type: "task.pause", taskId: command.taskId, attemptId: command.attemptId };
    case "WatchBrowser":
      return { type: "browser.watch", agentId: command.agentId };
    case "UnwatchBrowser":
      return { type: "browser.unwatch", agentId: command.agentId };
    case "StopBrowser":
      return { type: "browser.stop", agentId: command.agentId };
    case "TakeOverBrowser":
      return { type: "browser.takeover", agentId: command.agentId };
    case "ResumeBrowser":
      return { type: "browser.resume", agentId: command.agentId };
    case "AnswerPermission":
      return {
        type: "permission.response",
        requestId: command.requestId,
        allow: command.allow,
        ...(command.message !== undefined ? { message: command.message } : {}),
        // « Toujours autoriser » (#207) : le plus ancien bridge accepté (v27, #290) connaît le champ.
        ...(command.alwaysAllow === true && command.allow ? { alwaysAllow: true } : {}),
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
