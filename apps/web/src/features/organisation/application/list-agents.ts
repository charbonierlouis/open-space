import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : les agents (`officeId: null` = sans bureau, absent = tous). */
export class ListAgents {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(filter?: { officeId?: Id | null }): Promise<Result<Agent[], OrganisationError>> {
    return this.uow.run(async (tx) => ok(await tx.agents.list(filter)));
  }
}
