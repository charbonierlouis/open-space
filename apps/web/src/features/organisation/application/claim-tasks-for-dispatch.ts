import { selectDispatchable, toTaskAssignment, type TaskAssignment } from "../domain/dispatch";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { claimTask, type Task } from "../domain/task";
import { stepAssignment } from "../domain/workflow-engine";
import {
  isAwaitingDispatch,
  isRunActive,
  stepStarted,
  type WorkflowRun,
} from "../domain/workflow-run";
import { claimWorkflowStep, workflowDispatchView } from "../domain/workflow-task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : réserve les tâches à envoyer au bridge (une tentative par tâche) et renvoie leurs
 * affectations. Le verrou de répartition est posé avant toute lecture : deux réservations
 * concurrentes s'exécutent l'une après l'autre, la seconde voit les réservations de la première.
 * Chaque tâche choisie est ensuite verrouillée et revalidée (modifiée ou supprimée entre-temps :
 * elle est sautée). Seule la réservation est écrite ; l'état de la tâche ne change qu'au
 * `task.started` relayé par le navigateur.
 *
 * Étapes de workflow (#73) : la tâche d'un workflow reste « En cours ». Quand son étape attend la
 * répartition, elle est présentée à la sélection comme une tâche à faire (mêmes règles : agent libre,
 * bureau, capacité) puis réservée sous une nouvelle tentative, avec le prompt de l'étape. Une
 * exécution en pause, ou dont la session tourne, n'est jamais proposée ; la pause n'occupe ni agent
 * ni capacité.
 */
export class ClaimTasksForDispatch {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(capacity: number): Promise<Result<TaskAssignment[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const now = this.clock.now();
      const runs = new Map<string, WorkflowRun>(
        (await tx.workflowRuns.listActive()).map((run) => [run.taskId, run]),
      );
      const tasks = [
        ...(await tx.tasks.list({ status: "todo" })),
        ...(await tx.tasks.list({ status: "in_progress" })),
      ].flatMap((task): Task[] => dispatchView(task, runs.get(task.id)));
      const chosen = selectDispatchable(
        tasks,
        await tx.agents.list(),
        await tx.offices.list(),
        capacity,
        now,
      );
      const assignments: TaskAssignment[] = [];
      for (const candidate of chosen) {
        const task = await tx.tasks.getForUpdate(candidate.id);
        if (!task || task.agentId === null) continue;
        const agent = await tx.agents.get(task.agentId);
        const office = await tx.offices.get(task.officeId);
        if (!agent || !office) continue;
        const run = await tx.workflowRuns.getActiveByTask(task.id);
        // Revalide sur l'état verrouillé : seul cet état fait foi (la sélection date de la lecture).
        const view = dispatchView(task, run ?? undefined);
        if (selectDispatchable(view, [agent], [office], 1, now).length === 0) continue;
        const attemptId = this.ids.newId();
        if (run) {
          const started = stepStarted(run, attemptId, now);
          if (!started.ok) continue;
          const claimedTask = claimWorkflowStep(task, attemptId, now);
          await tx.tasks.save(claimedTask);
          await tx.workflowRuns.save(started.value);
          assignments.push(stepAssignment(claimedTask, agent, office, attemptId, started.value));
          continue;
        }
        const claimed = claimTask(task, attemptId, now);
        if (!claimed.ok) continue;
        await tx.tasks.save(claimed.value);
        assignments.push(toTaskAssignment(claimed.value, agent, office, attemptId));
      }
      return ok(assignments);
    });
  }
}

/**
 * Ce que la sélection voit d'une tâche : une tâche d'un workflow actif qui attend son étape paraît
 * « à faire » ; en pause, elle disparaît (ni agent occupé ni capacité) ; sa session tourne : « en
 * cours », comme toute tâche. Hors workflow : inchangée.
 */
function dispatchView(task: Task, run: WorkflowRun | undefined): Task[] {
  if (!run || !isRunActive(run) || task.status !== "in_progress") return [task];
  if (isAwaitingDispatch(run)) return [workflowDispatchView(task)];
  return run.status === "paused" ? [] : [task];
}
