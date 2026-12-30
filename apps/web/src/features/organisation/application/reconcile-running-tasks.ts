import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  LOST_SESSION_MESSAGE,
  isClaimLive,
  isSessionLost,
  loseTask,
  releaseToGroup,
  type ReportedSession,
  type Task,
} from "../domain/task";
import { isPaused, pauseTask, resumeTask } from "../domain/task-pause";
import { stepAbandoned, stepFailed, hasLiveAttempt } from "../domain/workflow-run";
import { runAtomically } from "./atomic";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { materializeDueRoutines } from "./materialize-routines";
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
    readonly alive: readonly ReportedSession[];
  }): Promise<Result<{ lost: Id[] }, OrganisationError>> {
    return runAtomically(this.uow, async (tx) => {
      // Routines (#122) : verrou de répartition d'abord (même ordre que la répartition), puis les
      // échéances arrivées créent leurs tâches ; le navigateur appelle déjà cette route régulièrement.
      await tx.tasks.lockDispatch();
      const now = this.clock.now();
      await materializeDueRoutines(tx, this.ids, now);
      const lost: Id[] = [];
      // Tâches en cours, et tâches à faire qui « tournent ailleurs » (refus task_already_running).
      const candidates = [
        ...(await tx.tasks.list({ status: "in_progress" })),
        ...(await tx.tasks.list({ status: "todo" })),
      ];
      for (const candidate of candidates) {
        await this.syncPause(tx, candidate, input.alive, now);
        if (!isSessionLost(candidate, input.alive, now)) continue;
        const task = await tx.tasks.getForUpdate(candidate.id);
        if (!task || !isSessionLost(task, input.alive, now)) continue;
        const run = await tx.workflowRuns.getActiveByTask(task.id);
        if (run) {
          // Tâche d'un workflow (#73) : en attente de son étape ou en pause, il n'y a aucune session
          // à perdre. Une session réservée mais disparue met le workflow en pause : la tâche reste
          // « En cours », jamais remise à faire, et l'étape n'est ni sautée ni rejouée d'office.
          if (!hasLiveAttempt(run) || task.attempt === null) continue;
          // Réservée mais jamais démarrée : comme une tâche normale, elle garde sa réservation
          // (`DISPATCH_LEASE_MS`) puis redevient répartissable ; ce n'est pas une session perdue.
          if (run.history.at(-1)?.launchedAt == null) {
            if (isClaimLive(task, now)) continue;
            await tx.workflowRuns.save(stepAbandoned(run, now));
            // Étape de groupe (#417) : l'agent n'a jamais démarré, un autre membre peut la prendre.
            await tx.tasks.save({
              ...releaseToGroup(task),
              attempt: null,
              pausedAt: null,
              updatedAt: now,
            });
            continue;
          }
          const failed = stepFailed(
            run,
            {
              attemptId: task.attempt.id,
              agentId: task.agentId as Id,
              message: LOST_SESSION_MESSAGE,
            },
            now,
          );
          if (failed.outcome === "ignored") continue;
          await tx.workflowRuns.save(failed.run);
          await tx.tasks.save({ ...task, attempt: null, pausedAt: null, updatedAt: now });
          await recordActivity(tx, this.ids, taskActivity("task.lost", task, now));
          lost.push(task.id);
          continue;
        }
        const next = loseTask(task, now);
        if (!next.ok) return next;
        await tx.tasks.save(next.value);
        await recordActivity(tx, this.ids, taskActivity("task.lost", task, now));
        lost.push(task.id);
      }
      return ok({ lost });
    });
  }

  /** Pause (#423) : l'ordinateur fait foi, un relais a pu se perdre pendant une coupure. */
  private async syncPause(
    tx: OrganisationTransaction,
    candidate: Task,
    alive: readonly ReportedSession[],
    now: number,
  ): Promise<void> {
    const reported = (task: Task) =>
      alive.find(({ taskId, attemptId }) => taskId === task.id && attemptId === task.attempt?.id);
    const session = reported(candidate);
    if (candidate.status !== "in_progress" || !session) return;
    if (isPaused(candidate) === (session.paused === true)) return;
    const task = await tx.tasks.getForUpdate(candidate.id);
    if (!task || task.agentId === null || !reported(task)) return;
    const synced = session.paused
      ? pauseTask(task, { agentId: task.agentId, attemptId: session.attemptId }, now)
      : resumeTask(task, now);
    if (synced.ok) await tx.tasks.save(synced.value);
  }
}
