import type { Id } from "@open-space/shared/domain";
import {
  isRoutineRunFinished,
  planMaterialization,
  type Routine,
  type RoutineSkip,
} from "../domain/routine";
import type { IdGenerator, OrganisationTransaction } from "./ports";
import { startRoutineRun } from "./routine-run";

/** Combien d'exécutions précédentes on relit pour savoir si la dernière est finie. */
const RECENT_RUNS = 20;

export interface Materialization {
  /** Tâches créées, dans l'ordre. */
  readonly created: readonly Id[];
  /** Échéances tracées comme sautées. */
  readonly skipped: readonly RoutineSkip[];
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
  for (const candidate of await tx.routines.listDue(now)) {
    const routine = await tx.routines.getForUpdate(candidate.id);
    if (!routine) continue;
    const recent = await tx.tasks.listByRoutine(routine.id, RECENT_RUNS);
    const plan = planMaterialization(routine, now, recent.every(isRoutineRunFinished));
    if (plan.routine === routine) continue;
    let skip = plan.skip;
    if (plan.run) {
      const link = { routineId: routine.id, dueAt: plan.run.dueAt, manual: false };
      const started = await startRoutineRun(tx, ids, routine, link, now);
      if (started.ok && started.value.kind === "created") created.push(started.value.task.id);
      else skip = { dueAt: plan.run.dueAt, reason: "assignee_unavailable", missedCount: 1 };
    }
    if (skip) {
      await tx.routines.recordSkip(routine.id, skip);
      skipped.push(skip);
    }
    await tx.routines.save({ ...plan.routine, updatedAt: now } satisfies Routine);
  }
  return { created, skipped };
}
