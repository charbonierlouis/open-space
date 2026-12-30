import type { Id } from "@open-space/shared/domain";
import {
  isRoutineRunFinished,
  planMaterialization,
  type PreviousRunState,
  type Routine,
  type RoutineSkip,
} from "../domain/routine";
import { isAwaitingAnswer, type Task } from "../domain/task";
import { isPaused } from "../domain/task-pause";
import type { IdGenerator, OrganisationTransaction } from "./ports";
import { startRoutineRun } from "./routine-run";

/** Combien d'exécutions précédentes on relit pour savoir si la dernière est finie. */
const RECENT_RUNS = 20;

export interface Materialization {
  /** Tâches créées, dans l'ordre. */
  readonly created: readonly Id[];
  /** Échéances tracées comme sautées. */
  readonly skipped: readonly RoutineSkip[];
  /**
   * Échéances qui avaient déjà leur tâche (filet de l'unicité) : rien n'est créé, la routine avance.
   * L'exécution existante est la trace ; on ne lève pas d'exception, qui annulerait toute la
   * répartition.
   */
  readonly duplicates: readonly number[];
}

/**
 * Matérialise les routines arrivées à échéance (#122) : pour chacune, au plus une tâche (ou une
 * échéance sautée, tracée), puis avance sa prochaine échéance. À appeler dans la transaction d'un
 * appel de `dispatch` ou de `reconcile`, **après** `tasks.lockDispatch()` : les appels concurrents
 * (autres onglets) se sérialisent, le second ne voit plus d'échéance arrivée. L'unicité
 * (routine, échéance) de la base est un filet de plus.
 *
 * Chaque routine est verrouillée et réévaluée (modifiée, mise en pause ou supprimée entre la lecture
 * et le verrou : c'est l'état verrouillé qui fait foi). Ordre des verrous : répartition, puis
 * routine, puis lignes des tâches.
 */
export async function materializeDueRoutines(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  now: number,
): Promise<Materialization> {
  const created: Id[] = [];
  const skipped: RoutineSkip[] = [];
  const duplicates: number[] = [];
  for (const candidate of await tx.routines.listDue(now)) {
    const routine = await tx.routines.getForUpdate(candidate.id);
    if (!routine) continue;
    const recent = await tx.tasks.listByRoutine(routine.id, RECENT_RUNS);
    const plan = planMaterialization(routine, now, await previousRunState(tx, recent));
    if (plan.routine === routine) continue;
    let skip = plan.skip;
    if (plan.run) {
      const { dueAt } = plan.run;
      if (recent.some((task) => task.routine?.dueAt === dueAt && !task.routine.manual)) {
        duplicates.push(dueAt);
      } else {
        const link = { routineId: routine.id, dueAt, manual: false };
        const started = await startRoutineRun(tx, ids, routine, link, now);
        if (started.ok && started.value.kind === "created") created.push(started.value.task.id);
        else skip = { dueAt, reason: "assignee_unavailable", missedCount: 1 };
      }
    }
    if (skip) {
      await traceSkip(tx, routine.id, skip, recent[0]?.routine?.dueAt ?? null);
      skipped.push(skip);
    }
    await tx.routines.save({ ...plan.routine, updatedAt: now } satisfies Routine);
  }
  return { created, skipped, duplicates };
}

/**
 * État de l'exécution précédente : on regarde la plus récente non finie et son workflow actif, s'il
 * y en a un. Lu sous le verrou de la routine, comme les tâches.
 */
async function previousRunState(
  tx: OrganisationTransaction,
  recent: readonly Task[],
): Promise<PreviousRunState> {
  const unfinished = recent.find((task) => !isRoutineRunFinished(task));
  if (!unfinished) return "finished";
  const run = await tx.workflowRuns.getActiveByTask(unfinished.id);
  if (run?.status !== "paused" && isAwaitingAnswer(unfinished)) return "question";
  return run?.status === "paused" || isPaused(unfinished) ? "paused" : "running";
}

/**
 * Trace une échéance sautée. Si la précédente tracée a la même raison et qu'aucune exécution n'a eu
 * lieu depuis (`lastRunDueAt` : échéance de la dernière tâche), les deux se fondent en une ligne
 * (échéance la plus récente, comptes additionnés) : une routine qui saute pendant des mois ne fait
 * pas grossir l'historique.
 */
async function traceSkip(
  tx: OrganisationTransaction,
  routineId: Id,
  skip: RoutineSkip,
  lastRunDueAt: number | null,
): Promise<void> {
  const previous = await tx.routines.latestSkip(routineId);
  const consecutive =
    previous !== null &&
    previous.reason === skip.reason &&
    previous.dueAt < skip.dueAt &&
    (lastRunDueAt === null || lastRunDueAt < previous.dueAt);
  if (consecutive) {
    await tx.routines.mergeSkip(routineId, previous.dueAt, {
      ...skip,
      missedCount: previous.missedCount + skip.missedCount,
    });
  } else {
    await tx.routines.recordSkip(routineId, skip);
  }
}
