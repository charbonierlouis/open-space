import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { isSessionLost, loseTask, type AliveSession } from "../domain/task";
import { runAtomically } from "./atomic";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : le navigateur rapporte les sessions vivantes du bridge (`bridge.snapshot`) ; toute
 * tâche en cours absente de cette liste et réservée depuis plus du délai de grâce (horloge du
 * serveur) est déclarée perdue (idem pour une tâche « qui tourne ailleurs » dont aucune session n'est
 * vivante) : retour à faire, échec « lost », entrée `task.lost` au journal.
 * Chaque tâche est verrouillée et réévaluée : une réconciliation concurrente (autre onglet) ne la
 * déclare pas perdue deux fois.
 */
export class ReconcileRunningTasks {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: {
    readonly alive: readonly AliveSession[];
  }): Promise<Result<{ lost: Id[] }, OrganisationError>> {
    return runAtomically(this.uow, async (tx) => {
      const now = this.clock.now();
      const lost: Id[] = [];
      // Tâches en cours, et tâches à faire qui « tournent ailleurs » (refus task_already_running).
      const candidates = [
        ...(await tx.tasks.list({ status: "in_progress" })),
        ...(await tx.tasks.list({ status: "todo" })),
      ];
      for (const candidate of candidates) {
        if (!isSessionLost(candidate, input.alive, now)) continue;
        const task = await tx.tasks.getForUpdate(candidate.id);
        if (!task || !isSessionLost(task, input.alive, now)) continue;
        const next = loseTask(task, now);
        if (!next.ok) return next;
        await tx.tasks.save(next.value);
        await recordActivity(tx, this.ids, taskActivity("task.lost", task, now));
        lost.push(task.id);
      }
      return ok({ lost });
    });
  }
}
