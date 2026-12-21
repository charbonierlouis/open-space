import type { Id } from "@open-space/shared/domain";
import type { RoutineRun } from "../application/routine-api";
import { routineLastResult, type RoutineSkipReason } from "../domain/routine";
import { runLabel } from "./routine-format";
import type { ResultTone } from "./routine-list-view";

// Historique d'une routine (#122) : chaque exécution est une tâche liée, chaque échéance ignorée est tracée.

export const HISTORY_EMPTY = "Aucune exécution pour l'instant.";

/** Combien de lignes l'historique demande. */
export const HISTORY_LIMIT = 20;

export interface HistoryRow {
  readonly key: string;
  /** La tâche de l'exécution ; `null` pour une échéance ignorée. */
  readonly taskId: Id | null;
  readonly title: string | null;
  /** « lundi 7 décembre à 8:00 » ; « lancée à la main · … » pour un essai. */
  readonly when: string;
  readonly outcome: string;
  readonly tone: ResultTone;
}

const SKIP_REASONS: Record<RoutineSkipReason, string> = {
  computer_off: "l'ordinateur était éteint",
  previous_running: "l'exécution précédente n'était pas finie",
  previous_paused: "le workflow attend votre action",
  assignee_unavailable: "le destinataire n'est plus disponible",
};

function taskOutcome(run: Extract<RoutineRun, { kind: "task" }>): {
  outcome: string;
  tone: ResultTone;
} {
  const { task } = run;
  switch (routineLastResult(task, null)?.kind) {
    case "validated":
      return { outcome: "Validée", tone: "good" };
    case "to_validate":
      return { outcome: "À valider", tone: "waiting" };
    case "failed":
      return { outcome: "En échec", tone: "bad" };
    default:
      return task.status === "in_progress"
        ? { outcome: "En cours", tone: "waiting" }
        : { outcome: "En attente", tone: "waiting" };
  }
}

export function historyRows(
  runs: readonly RoutineRun[],
  timeZone: string,
  now: number,
): HistoryRow[] {
  return runs.map((run, index) => {
    const date = runLabel(run.dueAt, timeZone, now);
    if (run.kind === "skipped") {
      const missed = run.missedCount > 1 ? ` (${run.missedCount} échéances manquées)` : "";
      return {
        key: `skipped:${run.dueAt}:${index}`,
        taskId: null,
        title: null,
        when: date,
        outcome: `${run.reason === "previous_paused" ? "Sautée" : "Ignorée"} : ${SKIP_REASONS[run.reason]}${missed}`,
        tone: "warning",
      };
    }
    return {
      key: `task:${run.task.id}`,
      taskId: run.task.id,
      title: run.task.title,
      when: run.task.routine?.manual ? `lancée à la main · ${date}` : date,
      ...taskOutcome(run),
    };
  });
}
