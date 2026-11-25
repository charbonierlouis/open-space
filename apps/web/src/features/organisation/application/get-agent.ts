import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : un agent par identifiant. */
export class GetAgent {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(agentId: Id): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const agent = await tx.agents.get(agentId);
      return agent ? ok(agent) : notFound("Agent introuvable.");
    });
  }
}
