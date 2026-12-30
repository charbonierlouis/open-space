import type { Id, TaskMessageRejectionReason } from "@open-space/shared/domain";
import type { SessionEvent, TaskMessageEvent } from "./session-events";
import type { TaskMessageDelivery } from "./task-message";

/** Au plus ce nombre d'entrées gardées par agent : les plus anciennes tombent. */
export const JOURNAL_MAX_ENTRIES = 100;
/** Longueur maximale (`String.length`) d'un texte du journal (chemin, commande, message). */
export const JOURNAL_MAX_TEXT = 300;

/** Famille d'un outil, en termes que l'utilisateur comprend. */
export type ToolKind = "read" | "search" | "edit" | "command" | "web" | "other";
export type JournalKind =
  | ToolKind
  | "message"
  | "user_message"
  | "permission"
  | "started"
  | "paused"
  | "resumed"
  | "finished";
export type PermissionIssue = "pending" | "allowed" | "denied" | "expired";

export interface JournalEntry {
  readonly id: number;
  /** Instant (ms epoch) où l'entrée a été notée. */
  readonly at: number;
  readonly kind: JournalKind;
  /** Chemin, commande, recherche, site ou message : texte brut venant du modèle, jamais interprété. */
  readonly text?: string;
  readonly outcome?: "completed" | "failed";
  readonly permission?: { readonly tool: ToolKind; readonly outcome: PermissionIssue };
  readonly requestId?: Id;
  /** Appel d'outil accordé automatiquement (connecteur autorisé, #298) : relevé à l'arrivée de l'appel. */
  readonly autoAllowed?: true;
  /** Message de l'utilisateur (#421) : son identifiant, son état et le motif d'un refus. */
  readonly messageId?: Id;
  readonly delivery?: TaskMessageDelivery;
  readonly rejection?: TaskMessageRejectionReason;
}

/** Journal de la tâche en cours (ou de la dernière) d'un agent, de la plus ancienne à la plus récente entrée. */
export interface AgentJournal {
  readonly taskId: Id;
  /** Instant (ms epoch) du démarrage de la tâche : gardé ici, la borne des entrées ne le fait pas tomber. */
  readonly startedAt: number;
  /** La fin de la tâche est notée : un nouvel événement de ce `taskId` est une relance. */
  readonly finished: boolean;
  readonly nextId: number;
  readonly entries: readonly JournalEntry[];
}

export type JournalBoard = Readonly<Record<Id, AgentJournal>>;

const KINDS: Readonly<Record<string, ToolKind>> = {
  Read: "read",
  Grep: "search",
  Glob: "search",
  Edit: "edit",
  Write: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
  Bash: "command",
  WebFetch: "web",
  WebSearch: "web",
};

const cut = (text: string): string =>
  text.length > JOURNAL_MAX_TEXT ? text.slice(0, JOURNAL_MAX_TEXT) : text;

const field = (input: unknown, ...names: string[]): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined;
  for (const name of names) {
    const value = (input as Record<string, unknown>)[name];
    if (typeof value === "string" && value !== "") return value;
  }
  return undefined;
};

function site(address: string): string {
  try {
    return new URL(address).hostname;
  } catch {
    return address;
  }
}

/** Famille et texte à montrer d'un appel d'outil (fonction pure, entrée jamais supposée conforme). */
export function describeTool(tool: string, input: unknown): { kind: ToolKind; text?: string } {
  const kind = KINDS[tool] ?? "other";
  let text: string | undefined;
  if (kind === "read" || kind === "edit") text = field(input, "file_path", "path", "notebook_path");
  else if (kind === "search") text = field(input, "pattern", "query", "path");
  else if (kind === "command") text = field(input, "command");
  else if (kind === "web") {
    const address = field(input, "url");
    text = address !== undefined ? site(address) : field(input, "query");
  }
  return { kind, ...(text !== undefined ? { text: cut(text) } : {}) };
}

const ISSUES: Readonly<Record<string, PermissionIssue>> = {
  allowed: "allowed",
  denied: "denied",
  timeout: "expired",
  cancelled: "expired",
};

function append(
  board: JournalBoard,
  agentId: Id,
  taskId: Id,
  entry: Omit<JournalEntry, "id">,
): JournalBoard {
  const known = board[agentId];
  const relaunched = known?.taskId === taskId && known.finished;
  const reuse = known?.taskId === taskId && !known.finished ? known : undefined;
  // Relance après la fin : nouveau journal, qui s'ouvre sur sa propre entrée de démarrage.
  const seed: AgentJournal = {
    taskId,
    startedAt: entry.at,
    finished: false,
    nextId: 1,
    entries: [],
  };
  const base =
    reuse ??
    (relaunched && entry.kind !== "started"
      ? { ...seed, nextId: 2, entries: [{ id: 1, at: entry.at, kind: "started" as const }] }
      : seed);
  const entries = [...base.entries, { ...entry, id: base.nextId }].slice(-JOURNAL_MAX_ENTRIES);
  return {
    ...board,
    [agentId]: {
      ...base,
      finished: entry.kind === "finished",
      nextId: base.nextId + 1,
      entries,
    },
  };
}

/** Change les entrées qui répondent à `matches` ; le tableau est renvoyé tel quel sinon. */
function updateEntries(
  board: JournalBoard,
  matches: (entry: JournalEntry) => boolean,
  change: (entry: JournalEntry) => JournalEntry,
): JournalBoard {
  let next = board;
  for (const [agentId, journal] of Object.entries(board)) {
    if (!journal.entries.some(matches)) continue;
    const entries = journal.entries.map((entry) => (matches(entry) ? change(entry) : entry));
    next = { ...next, [agentId]: { ...journal, entries } };
  }
  return next;
}

function applyMessage(board: JournalBoard, event: TaskMessageEvent, now: number): JournalBoard {
  const same = (entry: JournalEntry) => entry.messageId === event.messageId;
  if (event.status === "read") {
    return updateEntries(board, same, (entry) => ({ ...entry, delivery: "read" }));
  }
  if (event.status === "rejected") {
    const { reason } = event;
    return updateEntries(board, same, (entry) => ({
      ...entry,
      delivery: "rejected",
      rejection: reason,
    }));
  }
  const { agentId, taskId, messageId, status, text } = event;
  const known = board[agentId];
  if (known?.entries.some(same)) {
    // Un « envoyé » en retard ne fait pas revenir en arrière un message déjà reçu.
    return updateEntries(board, same, (entry) =>
      entry.delivery === "read" ? entry : { ...entry, delivery: status },
    );
  }
  const entry = { at: now, kind: "user_message" as const, text, messageId, delivery: status };
  // Écrire après la fin n'est pas une relance : le journal reste fini et garde ses entrées.
  if (known?.taskId !== taskId || !known.finished) return append(board, agentId, taskId, entry);
  const entries = [...known.entries, { ...entry, id: known.nextId }].slice(-JOURNAL_MAX_ENTRIES);
  return { ...board, [agentId]: { ...known, nextId: known.nextId + 1, entries } };
}

/** Démarrage de la tâche `taskId` d'après le journal, seulement s'il est bien celui de cette tâche. */
export function journalStartedAt(
  journal: Pick<AgentJournal, "taskId" | "startedAt"> | undefined,
  taskId: Id,
): number | undefined {
  return journal?.taskId === taskId ? journal.startedAt : undefined;
}

/**
 * Effet d'un événement sur les journaux (fonction pure) : un journal par agent, remis à zéro quand
 * une nouvelle tâche commence, conservé à la déconnexion. Le tableau reçu n'est jamais modifié ;
 * il est renvoyé tel quel quand rien ne change.
 */
export function applyToJournals(
  board: JournalBoard,
  event: SessionEvent,
  now: number,
  /** L'appel de cet outil est-il accordé automatiquement ? Absent : jamais marqué. */
  isAutoAllowed: (tool: string) => boolean = () => false,
): JournalBoard {
  switch (event.type) {
    case "status":
      if (event.taskId === undefined) return board;
      {
        const known = board[event.agentId];
        // Même tâche : rien de neuf, sauf une relance après sa fin (un statut libre n'en est pas une).
        if (known?.taskId === event.taskId && (!known.finished || event.activity === "idle")) {
          return board;
        }
      }
      return append(board, event.agentId, event.taskId, { at: now, kind: "started" });
    case "tool": {
      const { kind, text } = describeTool(event.tool, event.input);
      return append(board, event.agentId, event.taskId, {
        at: now,
        kind,
        ...(text !== undefined ? { text } : {}),
        ...(isAutoAllowed(event.tool) ? { autoAllowed: true as const } : {}),
      });
    }
    case "message":
      return append(board, event.agentId, event.taskId, {
        at: now,
        kind: "message",
        text: cut(event.text),
      });
    case "permission_requested": {
      const { request } = event;
      const { kind, text } = describeTool(request.tool, request.input);
      return append(board, request.agentId, request.taskId, {
        at: now,
        kind: "permission",
        requestId: request.requestId,
        permission: { tool: kind, outcome: "pending" },
        ...(text !== undefined ? { text } : {}),
      });
    }
    case "permission_resolved": {
      const journal = board[event.agentId];
      const outcome = ISSUES[event.outcome] ?? "expired";
      if (!journal?.entries.some((e) => e.requestId === event.requestId)) return board;
      const entries = journal.entries.map((e) =>
        e.requestId === event.requestId && e.permission
          ? { ...e, permission: { ...e.permission, outcome } }
          : e,
      );
      return { ...board, [event.agentId]: { ...journal, entries } };
    }
    case "task_finished":
      return append(board, event.agentId, event.taskId, {
        at: now,
        kind: "finished",
        outcome: event.outcome,
      });
    case "task_message":
      return applyMessage(board, event, now);
    case "unlinked":
      // Sans réponse du bridge, on ne sait pas si le message est parti.
      return updateEntries(
        board,
        (entry) => entry.delivery === "sending",
        (entry) => ({ ...entry, delivery: "unconfirmed" }),
      );
    case "task_paused": {
      const { agentId, taskId } = event;
      const last = board[agentId]?.taskId === taskId ? board[agentId].entries.at(-1) : undefined;
      // L'ordinateur rappelle l'état si on redemande la pause : une seule entrée.
      return last?.kind === "paused"
        ? board
        : append(board, agentId, taskId, { at: now, kind: "paused" });
    }
    case "task_resumed":
      return append(board, event.agentId, event.taskId, { at: now, kind: "resumed" });
    case "snapshot":
    case "task_started":
    case "task_control_requested":
    case "task_control_rejected":
    case "task_resume_failed":
    case "browser_frame":
    case "browser_action":
    case "browser_state":
      return board;
  }
}
