import type { Id } from "@open-space/shared/domain";
import type { AgentGroup } from "../domain/agent-group";
import { notFound, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : les groupes d'un bureau (#413), ou de toute l'entreprise (`null`, #414). */
export class ListAgentGroups {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(officeId: Id | null): Promise<Result<AgentGroup[], OrganisationError>> {
    return this.uow.run(async (tx) => {
      if (officeId === null) return ok([...(await tx.agentGroups.list())]);
      if (!(await tx.offices.get(officeId))) return notFound("Bureau introuvable.");
      return ok(await tx.agentGroups.listByOffice(officeId));
    });
  }
}
