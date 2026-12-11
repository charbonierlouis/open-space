import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { unknownReference, type OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import { createTask, type Task, type TaskDraft } from "../domain/task";
import type { Clock, IdGenerator, OrganisationTransaction, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

export type CreateTaskInput = TaskDraft & { readonly officeId: Id; readonly agentId?: Id | null };

/**
 * Crée la tâche dans la transaction de l'appelant (brique partagée) : `CreateTask` en fait un cas
 * d'usage, `AcceptTaskProposal` l'enchaîne avec la décision de la proposition, tout ou rien.
 */
export async function createTaskIn(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  clock: Clock,
  input: CreateTaskInput,
): Promise<Result<Task, OrganisationError>> {
  const office = await tx.offices.getForUpdate(input.officeId);
  if (!office) return unknownReference("officeId", "Bureau introuvable.");
  const agent = input.agentId ? await tx.agents.getForUpdate(input.agentId) : null;
  if (input.agentId && !agent) return unknownReference("agentId", "Agent introuvable.");
  const now = clock.now();
  const created = createTask({ id: ids.newId(), now }, input, agent);
  if (!created.ok) return created;
  await tx.tasks.save(created.value);
  await recordActivity(tx, ids, taskActivity("task.created", created.value, now));
  // `now + 1` : l'ordre du journal (at, id) reste déterministe, la création précède l'affectation.
  if (agent) await recordActivity(tx, ids, taskActivity("task.assigned", created.value, now + 1));
  return created;
}

/** Cas d'usage : créer une tâche dans un bureau, éventuellement affectée à un agent du bureau. */
export class CreateTask {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: CreateTaskInput): Promise<Result<Task, OrganisationError>> {
    return this.uow.run((tx) => createTaskIn(tx, this.ids, this.clock, input));
  }
}
