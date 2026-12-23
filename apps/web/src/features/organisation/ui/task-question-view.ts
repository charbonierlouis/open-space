import type { Id } from "@open-space/shared/domain";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { PendingQuestion, TaskExchange, TaskView } from "../domain/task";

// Questions des agents (#328, #260, #262), en français : fonctions pures. Les textes d'un agent sont
// toujours affichés bruts, jamais interprétés.

/** Les questions d'une tâche : celle qui attend, et celles qui ont leur réponse. */
export interface QuestionThread {
  readonly taskId: Id;
  readonly taskTitle: string;
  readonly pending: PendingQuestion | null;
  readonly exchanges: readonly TaskExchange[];
}

/** Questions des tâches non terminées d'un agent : celles qui attendent une réponse d'abord. */
export function questionThreads(agentId: Id, tasks: readonly TaskView[]): QuestionThread[] {
  return tasks
    .filter(
      (task) =>
        task.agentId === agentId &&
        task.status !== "done" &&
        (task.pendingQuestion !== null || task.exchanges.length > 0),
    )
    .map((task) => ({
      taskId: task.id,
      taskTitle: task.title,
      pending: task.pendingQuestion,
      exchanges: task.exchanges,
    }))
    .sort((a, b) => Number(b.pending !== null) - Number(a.pending !== null));
}

/** Où et quoi dire d'une réponse qui n'est pas partie : sous le champ, en information, ou à réessayer. */
export interface AnswerFailureView {
  readonly place: "field" | "notice" | "retry";
  readonly message: string;
}

export function answerFailure(failure: TaskChangeFailure): AnswerFailureView {
  if (failure.kind === "invalid") return { place: "field", message: failure.message };
  if (failure.kind === "rejected") {
    return failure.code === "question_not_pending"
      ? {
          place: "notice",
          message: "Cette question n'attend plus de réponse. Rien n'a été renvoyé à l'agent.",
        }
      : { place: "retry", message: failure.message };
  }
  return {
    place: "retry",
    message: "Votre réponse n'a pas pu être envoyée. Elle est conservée dans le champ : réessayez.",
  };
}

export function pendingQuestionsLabel(count: number): string {
  if (count === 0) return "Aucune question en attente";
  return count === 1 ? "1 question en attente" : `${count} questions en attente`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function ageLabel(from: number, now: number): string {
  const elapsed = now - from;
  if (elapsed < MINUTE) return "à l'instant";
  if (elapsed < HOUR) return `il y a ${Math.floor(elapsed / MINUTE)} min`;
  if (elapsed < DAY) return `il y a ${Math.floor(elapsed / HOUR)} h`;
  return `il y a ${Math.floor(elapsed / DAY)} j`;
}

const EXCERPT_LENGTH = 140;

/** La question sur une ligne, coupée par caractère entier. */
export function questionExcerpt(text: string): string {
  const chars = [...text.replace(/\s+/g, " ").trim()];
  return chars.length <= EXCERPT_LENGTH
    ? chars.join("")
    : `${chars.slice(0, EXCERPT_LENGTH - 1).join("")}…`;
}
