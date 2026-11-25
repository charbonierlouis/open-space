import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { notFound, unknownReference, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { assignTask, type Task } from "../domain/task";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/** Cas d'usage : affecter une tâche à un agent du bureau, ou la désaffecter (`null`). */
export class AssignTask {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(taskId: Id, agentId: Id | null): Promise<Result<Task, OrganisationError>> {
    return this.uow.run((tx) => this.executeIn(tx, taskId, agentId));
  }

  /** Dans la transaction d'un appelant (cas d'usage composé). */
  async executeIn(
    tx: OrganisationTransaction,
    taskId: Id,
    agentId: Id | null,
  ): Promise<Result<Task, OrganisationError>> {
    const known = await tx.tasks.get(taskId);
    if (!known) return notFound("Tâche introuvable.");
    // Verrous dans l'ordre bureau, agent puis tâche (le bureau sérialise l'affectation avec le
    // changement de dossier de travail) ; la tâche est relue une fois verrouillée.
    if (agentId !== null) await tx.offices.getForUpdate(known.officeId);
    const agent = agentId === null ? null : await tx.agents.getForUpdate(agentId);
    if (agentId !== null && !agent) return unknownReference("agentId", "Agent introuvable.");
    const task = await tx.tasks.getForUpdate(taskId);
    if (!task) return notFound("Tâche introuvable.");
    const now = this.clock.now();
    const assigned = assignTask(task, agent, now);
    if (!assigned.ok) return assigned;
    await tx.tasks.save(assigned.value);
    const entry = agent
      ? taskActivity("task.assigned", assigned.value, now)
      : taskActivity("task.unassigned", task, now);
    await recordActivity(tx, this.ids, entry);
    return ok(assigned.value);
  }
}
