import type { Id } from "@open-space/shared/domain";
import { taskActivity } from "../domain/activity";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Task } from "../domain/task";
import { answerQuestion } from "../domain/task-question";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";
import { recordActivity } from "./record-activity";

/**
 * Cas d'usage : l'utilisateur répond à la question d'un agent (#260). La réponse est écrite et la
 * question levée dans la MÊME transaction, sous le verrou de la tâche : la répartition ne peut pas
 * relancer l'agent avant que la réponse soit là, et de deux réponses simultanées une seule gagne
 * (l'autre reçoit `question_not_pending`).
 */
export class AnswerTaskQuestion {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(
    taskId: Id,
    input: { readonly attemptId: Id; readonly answer: string },
  ): Promise<Result<Task, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const task = await tx.tasks.getForUpdate(taskId);
      if (!task) return notFound("Tâche introuvable.");
      const run = await tx.workflowRuns.getActiveByTask(taskId);
      const now = this.clock.now();
      const answered = answerQuestion(task, { ...input, followsWorkflow: run !== null }, now);
      if (!answered.ok) return answered;
      await tx.tasks.save(answered.value);
      const text = answered.value.exchanges.at(-1)?.answer;
      await recordActivity(tx, this.ids, taskActivity("task.answered", answered.value, now, text));
      return ok(answered.value);
    });
  }
}
