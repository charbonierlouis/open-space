import type { Id } from "@open-space/shared/domain";
import { reviseAgentGroup, type AgentGroup, type AgentGroupDraft } from "../domain/agent-group";
import { notFound, type OrganisationError } from "../domain/errors";
import type { Result } from "../domain/result";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : renommer un groupe et / ou changer ses membres (#413), sous le verrou de répartition. */
export class UpdateAgentGroup {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    groupId: Id,
    changes: Partial<AgentGroupDraft>,
  ): Promise<Result<AgentGroup, OrganisationError>> {
    return this.uow.run(async (tx) => {
      await tx.tasks.lockDispatch();
      const group = await tx.agentGroups.get(groupId);
      const office = group && (await tx.offices.get(group.officeId));
      if (!group || !office) return notFound("Groupe introuvable.");
      const context = {
        office,
        siblings: await tx.agentGroups.listByOffice(office.id),
        agents: await tx.agents.list(),
      };
      const revised = reviseAgentGroup(group, changes, context, this.clock.now());
      if (revised.ok) await tx.agentGroups.save(revised.value);
      return revised;
    });
  }
}
