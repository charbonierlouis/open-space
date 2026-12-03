import type { Id } from "@open-space/shared/domain";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { ToolRef } from "../domain/tool";
import { effectiveTools } from "../domain/tool-access";
import type { OrganisationUnitOfWork } from "./ports";

/**
 * Cas d'usage : les outils effectifs d'un agent, entreprise ∩ bureau ∩ agent (#116), utilisés au
 * démarrage d'une session (`GET /api/agents/:id/tools/effective`). Le CEO n'en a aucun.
 */
export class GetEffectiveTools {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(agentId: Id): Promise<Result<ToolRef[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.get(agentId);
      if (!agent) return notFound("Agent introuvable.");
      const office = agent.officeId === null ? null : await tx.offices.get(agent.officeId);
      return ok(effectiveTools(await tx.tools.list(), office, agent));
    });
  }
}
