import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { unknownReference, type OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import { createTask, type Task, type TaskDraft } from "../domain/task";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

export type CreateTaskInput = TaskDraft & { readonly officeId: Id; readonly agentId?: Id | null };

/** Cas d'usage : créer une tâche dans un bureau, éventuellement affectée à un agent du bureau. */
export class CreateTask {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: CreateTaskInput): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = await tx.offices.getForUpdate(input.officeId);
      if (!office) return unknownReference("officeId", "Bureau introuvable.");
      const agent = input.agentId ? await tx.agents.getForUpdate(input.agentId) : null;
      if (input.agentId && !agent) return unknownReference("agentId", "Agent introuvable.");
      const now = this.clock.now();
      const created = createTask({ id: this.ids.newId(), now }, input, agent);
      if (!created.ok) return created;
      await tx.tasks.save(created.value);
      await recordActivity(tx, this.ids, taskActivity("task.created", created.value, now));
      // `now + 1` : l'ordre du journal (at, id) reste déterministe, la création précède l'affectation.
      if (agent)
        await recordActivity(tx, this.ids, taskActivity("task.assigned", created.value, now + 1));
      return created;
    });
  }
}
