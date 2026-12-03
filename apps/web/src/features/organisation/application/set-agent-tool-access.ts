import type { Id } from "@open-space/shared/domain";
import { setAgentToolAccess, type Agent } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import {
  checkToolAccess,
  ensureAccessWithin,
  resolveToolIds,
  type ToolAccessDraft,
} from "../domain/tool-access";
import type { Clock, OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : définir l'accès d'un agent aux outils (#116). La sélection `explicit` doit être
 * incluse dans les outils de son bureau (ceux de l'entreprise s'il n'en a pas), sinon refus
 * explicite. Verrous : outils, puis agent ; le bureau est lu après le verrou de l'agent (un
 * déplacement concurrent, qui verrouille le bureau puis l'agent, est donc vu).
 */
export class SetAgentToolAccess {
  constructor(
    private readonly uow: OrganisationUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(agentId: Id, draft: ToolAccessDraft): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const access = checkToolAccess(draft);
      if (!access.ok) return access;
      await tx.tools.lockChanges();
      const agent = await tx.agents.getForUpdate(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const companyIds = (await tx.tools.list()).map((tool) => tool.id);
      const office = agent.officeId === null ? null : await tx.offices.get(agent.officeId);
      const officeIds = office ? resolveToolIds(office.toolAccess, companyIds) : companyIds;
      const within = ensureAccessWithin(access.value, officeIds);
      if (!within.ok) return within;
      const updated = setAgentToolAccess(agent, within.value, this.clock.now());
      if (!updated.ok) return updated;
      await tx.agents.save(updated.value);
      return ok(updated.value);
    });
  }
}
