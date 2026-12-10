import { taskActivity } from "../domain/activity";
import { isCeoAgent } from "../domain/ceo";
import { findDefaultWorkflow } from "../domain/default-workflows";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { routineTask, type Routine } from "../domain/routine";
import type { Task, TaskRoutineLink } from "../domain/task";
import { agentOfStep, currentStep, startWorkflowRun } from "../domain/workflow-run";
import { beginWorkflowTask } from "../domain/workflow-task";
import type { IdGenerator, OrganisationTransaction } from "./ports";
import { recordActivity } from "./record-activity";

/** Ce que donne le lancement d'une exécution de routine. */
export type RoutineRunOutcome =
  | { readonly kind: "created"; readonly task: Task }
  /** Le destinataire n'existe plus ou ne peut plus tenir la tâche : rien n'a été créé. */
  | { readonly kind: "unavailable"; readonly message: string };

const unavailable = (message: string): Result<RoutineRunOutcome, OrganisationError> =>
  ok({ kind: "unavailable", message });

/**
 * Crée la tâche d'UNE exécution de la routine, dans la transaction de l'appelant, et la confie à son
 * destinataire exactement comme si l'utilisateur l'avait fait à la main :
 *  - agent : tâche « à faire » dans son bureau (la répartition la réserve) ;
 *  - CEO : tâche « à faire » chez le CEO, dans son bureau, en attente de sa décision (#88) ;
 *  - workflow : tâche lancée dans le workflow, première étape en attente de la répartition (#73).
 * L'unicité (routine, échéance) des tâches est le dernier filet contre un doublon.
 */
export async function startRoutineRun(
  tx: OrganisationTransaction,
  ids: IdGenerator,
  routine: Routine,
  link: TaskRoutineLink,
  now: number,
): Promise<Result<RoutineRunOutcome, OrganisationError>> {
  const agents = await tx.agents.list();
  const creation = { id: ids.newId(), now };
  const { assignee } = routine;

  if (assignee.kind === "workflow") {
    const workflow =
      findDefaultWorkflow(assignee.workflowId) ?? (await tx.workflows.get(assignee.workflowId));
    if (!workflow) return unavailable("Le workflow de la routine n'existe plus.");
    const created = routineTask(creation, routine, link, null);
    if (!created.ok) return created;
    const run = startWorkflowRun(
      { id: ids.newId(), now },
      { taskId: creation.id, workflow, agents },
    );
    if (!run.ok) return unavailable(run.error.message);
    const first = agents.find(
      (agent) => agent.id === agentOfStep(run.value, currentStep(run.value)),
    );
    const begun = first ? beginWorkflowTask(created.value, first, now) : null;
    if (!begun || !begun.ok) return unavailable("L'agent de la première étape est indisponible.");
    await tx.tasks.save(begun.value);
    await tx.workflowRuns.save(run.value);
    await recordActivity(tx, ids, taskActivity("task.created", created.value, now));
    await recordActivity(
      tx,
      ids,
      taskActivity("workflow.started", begun.value, now + 1, workflow.name),
    );
    return ok({ kind: "created", task: begun.value });
  }

  const agent =
    assignee.kind === "ceo"
      ? agents.find(isCeoAgent)
      : agents.find((candidate) => candidate.id === assignee.agentId);
  if (!agent) {
    return unavailable(
      assignee.kind === "ceo" ? "Le CEO est introuvable." : "L'agent de la routine n'existe plus.",
    );
  }
  if (agent.officeId === null) return unavailable("L'agent de la routine n'a plus de bureau.");
  // Le bureau de la tâche est celui où l'agent travaille aujourd'hui (il a pu changer de bureau).
  const created = routineTask(creation, { ...routine, officeId: agent.officeId }, link, agent);
  if (!created.ok) return created;
  await tx.tasks.save(created.value);
  await recordActivity(tx, ids, taskActivity("task.created", created.value, now));
  await recordActivity(tx, ids, taskActivity("task.assigned", created.value, now + 1));
  return ok({ kind: "created", task: created.value });
}
