import type { Id } from "@open-space/shared/domain";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Une question qui attend l'utilisateur, avec ce qu'il faut pour la reconnaître. */
export interface PendingQuestionItem {
  readonly taskId: Id;
  readonly taskTitle: string;
  readonly agentId: Id;
  readonly agentName: string;
  readonly question: string;
  readonly askedAt: number;
}

/**
 * Cas d'usage : toutes les questions en attente de l'entreprise (#262), la plus ancienne d'abord. Lue
 * côté serveur : un comptage sur les tâches chargées par le navigateur serait faux dès qu'elles sont
 * paginées.
 */
export class ListPendingQuestions {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<PendingQuestionItem[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      const waiting = await tx.tasks.listAwaitingAnswer();
      if (waiting.length === 0) return ok([]);
      const names = new Map((await tx.agents.list()).map((agent) => [agent.id, agent.name]));
      return ok(
        waiting
          .flatMap(({ id, title, agentId, pendingQuestion }) =>
            agentId === null || pendingQuestion === null
              ? []
              : [
                  {
                    taskId: id,
                    taskTitle: title,
                    agentId,
                    agentName: names.get(agentId) ?? "",
                    question: pendingQuestion.text,
                    askedAt: pendingQuestion.askedAt,
                  },
                ],
          )
          .sort((a, b) => a.askedAt - b.askedAt || (a.taskId < b.taskId ? -1 : 1)),
      );
    });
  }
}
