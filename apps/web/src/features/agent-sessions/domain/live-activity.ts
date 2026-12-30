import type { AgentActivity, Id } from "@open-space/shared/domain";
import type { SessionEvent } from "./session-events";

/** Ce que fait un agent en ce moment, pour la tâche qu'il exécute. */
export interface LiveActivity {
  readonly agentId: Id;
  readonly taskId: Id;
  readonly activity: AgentActivity;
  /** Phrase courte (outil, fichier, commande) : texte du modèle, à afficher en texte brut. */
  readonly detail?: string;
  /** Dernier texte produit par l'agent pour cette tâche. */
  readonly lastMessage?: string;
  /** Instant (ms epoch) où l'agent est entré dans cette activité. */
  readonly since: number;
}

/** Activité en direct de chaque agent, indexée par agent ; un agent au repos n'y figure pas. */
export type LiveBoard = Readonly<Record<Id, LiveActivity>>;

function without(board: LiveBoard, agentId: Id): LiveBoard {
  return Object.fromEntries(Object.entries(board).filter(([id]) => id !== agentId));
}

/** Durée d'affichage de la pastille « Terminé » (#230), depuis l'instant où le statut est reçu. */
export const DONE_BUBBLE_MS = 30_000;

/**
 * Instant (ms) où la pastille « Terminé » de cette entrée s'éteint ; `null` pour toute autre activité.
 * « Erreur » n'expire jamais : elle demande une action et reste jusqu'à la prochaine activité.
 */
export function doneBubbleExpiry(live: LiveActivity): number | null {
  return live.activity === "done" ? live.since + DONE_BUBBLE_MS : null;
}

/** Prochain instant (ms) où une pastille « Terminé » encore affichée s'éteint ; `null` sans pastille. */
export function nextDoneExpiry(board: LiveBoard, now: number): number | null {
  const upcoming = Object.values(board)
    .map(doneBubbleExpiry)
    .filter((at): at is number => at !== null && at > now);
  return upcoming.length === 0 ? null : Math.min(...upcoming);
}

/** Activités qui comptent comme « au travail » (barre du haut, #15). */
const WORKING: ReadonlySet<AgentActivity> = new Set<AgentActivity>([
  "thinking",
  "reading",
  "editing",
  "running_command",
  "waiting_permission",
]);

/** Nombre d'agents au travail en ce moment. */
export function countWorkingAgents(board: LiveBoard): number {
  return Object.values(board).filter((live) => WORKING.has(live.activity)).length;
}

/**
 * Effet d'un événement sur l'activité en direct (fonction pure). Remise à zéro d'un agent quand son
 * statut n'a plus de tâche ou quand sa tâche se termine ; remise à zéro de tous à la perte du lien.
 * Le tableau reçu n'est jamais modifié ; il est renvoyé tel quel quand rien ne change.
 */
export function applyToBoard(board: LiveBoard, event: SessionEvent, now: number): LiveBoard {
  switch (event.type) {
    case "status": {
      if (event.taskId === undefined)
        return event.agentId in board ? without(board, event.agentId) : board;
      const known = board[event.agentId];
      const sameTask = known?.taskId === event.taskId;
      const next: LiveActivity = {
        agentId: event.agentId,
        taskId: event.taskId,
        activity: event.activity,
        ...(event.detail !== undefined ? { detail: event.detail } : {}),
        ...(sameTask && known.lastMessage !== undefined ? { lastMessage: known.lastMessage } : {}),
        since: sameTask && known.activity === event.activity ? known.since : now,
      };
      return { ...board, [event.agentId]: next };
    }
    case "message": {
      const known = board[event.agentId];
      if (!known || known.taskId !== event.taskId) return board;
      return { ...board, [event.agentId]: { ...known, lastMessage: event.text } };
    }
    case "task_finished": {
      const known = board[event.agentId];
      return known?.taskId === event.taskId ? without(board, event.agentId) : board;
    }
    case "snapshot":
      return Object.fromEntries(
        event.snapshot.running.map((session) => [
          session.agentId,
          {
            agentId: session.agentId,
            taskId: session.taskId,
            activity: session.activity,
            ...(session.detail !== undefined ? { detail: session.detail } : {}),
            since: now,
          } satisfies LiveActivity,
        ]),
      );
    case "unlinked":
      return {};
    case "tool":
    case "task_message":
    case "task_started":
    case "task_control_requested":
    case "task_control_rejected":
    case "task_resume_failed":
    case "task_paused":
    case "task_resumed":
    case "permission_requested":
    case "permission_resolved":
    case "browser_frame":
    case "browser_action":
    case "browser_state":
      return board;
  }
}
