import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { dispatchCapacity } from "../domain/agent-limit";
import {
  dispatchView,
  takenSeats,
  toTaskResumption,
  type TaskResumption,
} from "../domain/dispatch";
import { conflict, notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { resumeTask } from "../domain/task-pause";
import { effectiveTools } from "../domain/tool-access";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";
import { stepDispatchState, withOrganisation } from "./session-configuration";

/**
 * Cas d'usage : l'utilisateur reprend une tâche en pause (#423). Même règle de place que la répartition
 * (#396), sous le même verrou : la place est prise ICI, avant l'envoi à l'ordinateur, sinon une autre
 * tâche pourrait la prendre entre-temps. Si l'ordinateur refuse, le navigateur relaie de nouveau
 * `paused` ; s'il disparaît, la réconciliation suivante rétablit la pause.
 *
 * Renvoie la configuration de l'agent MAINTENANT : un droit retiré pendant la pause l'est à la reprise.
 */
export class ResumePausedTask {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** `announced` : capacité de l'ordinateur relié, annoncée par le navigateur. */
  execute(taskId: Id, announced: number): Promise<Result<TaskResumption, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const now = this.clock.now();
      const resumed = resumeTask(task, now);
      if (!resumed.ok) return resumed;
      const agent = task.agentId === null ? null : await tx.agents.get(task.agentId);
      const office = await tx.offices.get(task.officeId);
      if (!agent || !office || task.attempt === null) return notFound("Agent introuvable.");
      if (agent.officeId !== office.id) {
        return conflict("agent_not_in_office", "L'agent n'est plus dans le bureau de la tâche.");
      }

      const runs = new Map((await tx.workflowRuns.listActive()).map((run) => [run.taskId, run]));
      const others = [
        ...(await tx.tasks.list({ status: "todo" })),
        ...(await tx.tasks.list({ status: "in_progress" })),
      ].flatMap((other) => dispatchView(other, stepDispatchState(runs.get(other.id))));
      const capacity = dispatchCapacity(await tx.agentLimit.get(), announced);
      if (takenSeats(others, now) >= capacity) {
        return conflict(
          "no_free_seat",
          "Toutes les places sont prises : réessayez quand un agent aura fini.",
        );
      }

      await tx.tasks.save(resumed.value);
      await recordActivity(tx, this.ids, taskActivity("task.resumed", resumed.value, now));
      const tools = effectiveTools(await tx.tools.list(), office, agent);
      return ok(
        await withOrganisation(
          tx,
          toTaskResumption(resumed.value, agent, office, task.attempt.id, tools),
          resumed.value,
          await tx.agents.list(),
          await tx.offices.list(),
          await tx.workflows.list(),
          await tx.agentGroups.list(),
        ),
      );
    });
  }
}
