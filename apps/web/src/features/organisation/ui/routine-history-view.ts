import type { Id } from "@open-space/shared/domain";
import type { RoutineRun } from "../application/routine-api";
import { routineLastResult, type RoutineSkipReason } from "../domain/routine";
import { runLabel } from "./routine-format";
import { progressResult } from "./routine-progress-view";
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
  /** Nom accessible de « Détail des étapes » ; `null` si l'exécution n'a pas suivi de workflow. */
  readonly detailLabel: string | null;
  /** Nom accessible de « Voir la tâche » ; `null` pour une échéance ignorée. */
  readonly taskLabel: string | null;
}

export const DETAIL_LABEL = "Détail des étapes";
export const TASK_LABEL = "Voir la tâche";
export const BACK_TO_HISTORY = "← Retour à l'historique";
export const DETAIL_FAILED = "Le détail de cette exécution n'a pas pu être chargé.";

const SKIP_REASONS: Record<RoutineSkipReason, string> = {
  computer_off: "l'ordinateur était éteint",
  previous_running: "l'exécution précédente n'était pas finie",
  previous_paused: "l'exécution précédente est en pause",
  previous_question: "l'agent attend votre réponse",
  assignee_unavailable: "le destinataire n'est plus disponible",
};

/** Échéances sautées parce que l'exécution précédente attend l'utilisateur. */
const WAITING_FOR_YOU: readonly RoutineSkipReason[] = ["previous_paused", "previous_question"];

function taskOutcome(run: Extract<RoutineRun, { kind: "task" }>): {
  outcome: string;
  tone: ResultTone;
} {
  const { task } = run;
  const kind = routineLastResult(task, null)?.kind;
  const progress = progressResult(run.workflowProgress, kind);
  if (progress) return { outcome: progress.text, tone: progress.tone };
  switch (kind) {
    case "validated":
      return { outcome: "Validée", tone: "good" };
    case "to_validate":
      return { outcome: "À valider", tone: "waiting" };
    case "waiting_answer":
      return { outcome: "Attend votre réponse", tone: "warning" };
    case "paused":
      return { outcome: "En pause", tone: "warning" };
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
        outcome: `${WAITING_FOR_YOU.includes(run.reason) ? "Sautée" : "Ignorée"} : ${SKIP_REASONS[run.reason]}${missed}`,
        tone: "warning",
        detailLabel: null,
        taskLabel: null,
      };
    }
    const when = run.task.routine?.manual ? `lancée à la main · ${date}` : date;
    return {
      key: `task:${run.task.id}`,
      taskId: run.task.id,
      title: run.task.title,
      when,
      ...taskOutcome(run),
      detailLabel: run.workflowProgress ? `${DETAIL_LABEL}, exécution : ${when}` : null,
      taskLabel: `${TASK_LABEL}, exécution : ${when}`,
    };
  });
}
