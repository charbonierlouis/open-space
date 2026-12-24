import type { Id } from "@open-space/shared/domain";
import { ensureGroupDeletable } from "../domain/agent-group";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : supprimer un groupe d'agents (#413), sous le verrou de répartition. Ses membres restent.
 * Refusé tant que des tâches ouvertes lui sont confiées (#415) ; une tâche terminée perd sa mention.
 */
export class DeleteAgentGroup {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(groupId: Id): Promise<Result<void, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      if (!(await tx.agentGroups.get(groupId))) return notFound("Groupe introuvable.");
      const deletable = ensureGroupDeletable(await tx.tasks.list({ groupId }));
      if (!deletable.ok) return deletable;
      await tx.tasks.detachGroup(groupId);
      await tx.agentGroups.delete(groupId);
      return ok(undefined);
    });
  }
}
