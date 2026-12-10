import { estimateRunsPerWeek } from "../domain/routine-summary";
import {
  nextOccurrences,
  routineLastResult,
  type Routine,
  type RoutineLastResult,
} from "../domain/routine";
import type { OrganisationTransaction } from "./ports";

/** Combien d'exécutions à venir la liste affiche (aperçu du réglage). */
export const PREVIEW_RUNS = 3;

/** Une routine telle que la liste la présente : prochaines exécutions et dernier résultat. */
export interface RoutineView {
  readonly routine: Routine;
  /** Les prochaines exécutions (ms) ; vide quand la routine est en pause ou terminée. */
  readonly nextRuns: readonly number[];
  readonly lastResult: RoutineLastResult | null;
  /** Exécutions par semaine en moyenne, mesurées sur les 28 jours qui suivent `now`. */
  readonly runsPerWeek: number;
}

export async function routineView(
  tx: OrganisationTransaction,
  routine: Routine,
  now: number,
): Promise<RoutineView> {
  const [lastTask] = await tx.tasks.listByRoutine(routine.id, 1);
  return {
    routine,
    nextRuns: routine.status === "active" ? nextOccurrences(routine, now, PREVIEW_RUNS) : [],
    lastResult: routineLastResult(lastTask ?? null, await tx.routines.latestSkip(routine.id)),
    runsPerWeek: estimateRunsPerWeek(routine.schedule, routine.timeZone, now),
  };
}
