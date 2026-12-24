import type { Id } from "@open-space/shared/domain";
import { createAgentGroup, type AgentGroup, type AgentGroupDraft } from "../domain/agent-group";
import { notFound, type OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : créer un groupe d'agents dans un bureau (#413). Le verrou de répartition suffit : le
 * déplacement, le renvoi et la fermeture de bureau le prennent aussi, donc ni le bureau ni
 * l'affectation des membres ne changent pendant la vérification.
 */
export class CreateAgentGroup {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(officeId: Id, draft: AgentGroupDraft): Promise<Result<AgentGroup, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const office = await tx.offices.get(officeId);
      if (!office) return notFound("Bureau introuvable.");
      const created = createAgentGroup({ id: this.ids.newId(), now: this.clock.now() }, draft, {
        office,
        siblings: await tx.agentGroups.listByOffice(officeId),
        agents: await tx.agents.list(),
      });
      if (created.ok) await tx.agentGroups.save(created.value);
      return created;
    });
  }
}
