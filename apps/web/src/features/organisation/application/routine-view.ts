import type { Id } from "@open-space/shared/domain";
import { estimateRunsPerWeek } from "../domain/routine-summary";
import {
  nextOccurrences,
  routineLastResult,
  isRoutineRunFinished,
  type Routine,
  type RoutineBlocked,
  type RoutineLastResult,
} from "../domain/routine";
import { currentStep, workflowProgress } from "../domain/workflow-run";
import type { OrganisationTransaction } from "./ports";

/** Combien d'exécutions à venir la liste affiche (aperçu du réglage). */
export const PREVIEW_RUNS = 3;

/** Une routine telle que la liste la présente : prochaines exécutions et dernier résultat. */
export interface RoutineView {
  readonly routine: Routine;
  /** Les prochaines exécutions (ms) ; vide quand la routine est en pause ou terminée. */
  readonly nextRuns: readonly number[];
  readonly lastResult: RoutineLastResult | null;
  /** Le workflow de l'exécution en cours est en pause ; `null` sinon. */
  readonly blocked: RoutineBlocked | null;
  /** Exécutions par semaine en moyenne, mesurées sur les 28 jours qui suivent `now`. */
  readonly runsPerWeek: number;
}

export async function routineView(
  tx: OrganisationTransaction,
  routine: Routine,
  now: number,
): Promise<RoutineView> {
  const [lastTask] = await tx.tasks.listByRoutine(routine.id, 1);
  const run =
    lastTask && !isRoutineRunFinished(lastTask)
      ? await tx.workflowRuns.getActiveByTask(lastTask.id)
      : null;
  const blocked: RoutineBlocked | null =
    run?.status === "paused"
      ? {
          stepName: currentStep(run).title,
          pauseMessage: run.pauseMessage,
          runId: run.id,
          taskId: run.taskId,
        }
      : null;
  const lastResult = routineLastResult(lastTask ?? null, await tx.routines.latestSkip(routine.id));
  return {
    routine,
    nextRuns: routine.status === "active" ? nextOccurrences(routine, now, PREVIEW_RUNS) : [],
    lastResult: await withProgress(tx, routine, lastTask?.id, lastResult),
    blocked,
    runsPerWeek: estimateRunsPerWeek(routine.schedule, routine.timeZone, now),
  };
}

/** Ajoute l'avancement du workflow au résultat d'une exécution ; une échéance sautée n'en a pas. */
async function withProgress(
  tx: OrganisationTransaction,
  routine: Routine,
  lastTaskId: Id | undefined,
  result: RoutineLastResult | null,
): Promise<RoutineLastResult | null> {
  if (!result || !lastTaskId || routine.assignee.kind !== "workflow") return result;
  if (result.kind.startsWith("skipped_")) return result;
  const run = await tx.workflowRuns.latestByTask(lastTaskId);
  return run ? { ...result, workflowProgress: workflowProgress(run) } : result;
}
