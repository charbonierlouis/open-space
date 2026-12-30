import type { Id, TaskControlRejectionReason } from "@open-space/shared/domain";
import type { SessionEvent } from "./session-events";

/** Où en est la pause d'une tâche (#423). `working` : l'agent travaille (une demande a été refusée). */
export type PausePhase = "working" | "pausing" | "paused" | "resuming";

export interface TaskPause {
  readonly phase: PausePhase;
  /** Refus de l'ordinateur à la dernière demande. */
  readonly rejection?: {
    readonly command: "pause" | "resume";
    readonly reason: TaskControlRejectionReason;
  };
  /** Pourquoi la reprise n'est pas partie (place, liaison) : phrase prête à afficher. */
  readonly message?: string;
}

/** Pause de chaque tâche, telle que l'ordinateur l'annonce ; absente : l'agent travaille. */
export type PauseBoard = Readonly<Record<Id, TaskPause>>;

const without = (board: PauseBoard, taskId: Id): PauseBoard =>
  taskId in board
    ? Object.fromEntries(Object.entries(board).filter(([known]) => known !== taskId))
    : board;

export function applyToPauses(board: PauseBoard, event: SessionEvent): PauseBoard {
  switch (event.type) {
    case "task_control_requested":
      return {
        ...board,
        [event.taskId]: { phase: event.command === "pause" ? "pausing" : "resuming" },
      };
    case "task_paused":
      return { ...board, [event.taskId]: { phase: "paused" } };
    case "task_control_rejected": {
      const { command, reason } = event;
      const phase = command === "pause" || reason === "not_paused" ? "working" : "paused";
      return { ...board, [event.taskId]: { phase, rejection: { command, reason } } };
    }
    case "task_resume_failed":
      // La tâche a pu reprendre depuis un autre onglet : seule une reprise en cours est annulée.
      return board[event.taskId]?.phase === "resuming"
        ? { ...board, [event.taskId]: { phase: "paused", message: event.message } }
        : board;
    case "task_started":
    case "task_resumed":
    case "task_finished":
      return without(board, event.taskId);
    case "snapshot":
      return Object.fromEntries(
        (event.snapshot.paused ?? []).map(({ taskId }) => [taskId, { phase: "paused" as const }]),
      );
    case "unlinked":
      return {};
    default:
      return board;
  }
}
