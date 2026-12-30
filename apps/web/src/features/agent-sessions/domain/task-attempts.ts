import type { Id } from "@open-space/shared/domain";
import type { SessionEvent } from "./session-events";

/**
 * Tentative en cours de chaque tâche (par `taskId`), telle que l'ordinateur l'annonce : un message à
 * un agent la vise (#421).
 */
export type AttemptBoard = Readonly<Record<Id, Id>>;

export function applyToAttempts(board: AttemptBoard, event: SessionEvent): AttemptBoard {
  switch (event.type) {
    case "task_started":
    case "task_resumed":
      return board[event.taskId] === event.attemptId
        ? board
        : { ...board, [event.taskId]: event.attemptId };
    case "task_finished": {
      if (!(event.taskId in board)) return board;
      return Object.fromEntries(
        Object.entries(board).filter(([taskId]) => taskId !== event.taskId),
      );
    }
    case "snapshot":
      return Object.fromEntries(
        [...event.snapshot.running, ...(event.snapshot.paused ?? [])].flatMap(
          ({ taskId, attemptId }) => (attemptId === undefined ? [] : [[taskId, attemptId]]),
        ),
      );
    case "unlinked":
      return {};
    default:
      return board;
  }
}
