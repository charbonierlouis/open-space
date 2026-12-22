import type { RoutineLastResultKind } from "../domain/routine";
import type { WorkflowProgress } from "../domain/workflow-run";
import type { ResultTone } from "./routine-list-view";

// Avancement d'une exécution de routine workflow (#234), en français : le même texte dans la liste des
// routines et dans l'historique.

export function progressText({
  stepIndex,
  stepCount,
  stepTitle,
  status,
}: WorkflowProgress): string {
  switch (status) {
    case "running":
      return `Étape ${stepIndex}/${stepCount} : ${stepTitle} (en cours)`;
    case "paused":
      return `En pause : ${stepTitle}`;
    case "done":
      return "Terminé";
    case "stopped":
      return `Arrêté à l'étape ${stepIndex}/${stepCount}`;
  }
}

/**
 * L'avancement combiné à l'état de la tâche : un workflow fini dit aussi s'il reste à valider. `null`
 * quand il n'explique pas la tâche (absent, ou tâche refaite hors du workflow) : l'état de la tâche
 * s'affiche alors comme pour une routine sans workflow.
 */
export function progressResult(
  progress: WorkflowProgress | undefined,
  kind: RoutineLastResultKind | undefined,
): { text: string; tone: ResultTone } | null {
  if (!progress) return null;
  const text = progressText(progress);
  if (progress.status === "running" || progress.status === "paused") {
    if (kind !== "running") return null;
    return { text, tone: progress.status === "paused" ? "warning" : "waiting" };
  }
  const stopped = progress.status === "stopped";
  if (kind === "validated") return { text: `${text} · validé`, tone: stopped ? "warning" : "good" };
  if (kind === "to_validate") {
    return { text: `${text} · à valider`, tone: stopped ? "warning" : "waiting" };
  }
  return null;
}
