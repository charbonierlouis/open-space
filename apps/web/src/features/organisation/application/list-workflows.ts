import { DEFAULT_WORKFLOWS } from "../domain/default-workflows";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : les workflows par défaut, puis ceux de l'entreprise (ordre de création). */
export class ListWorkflows {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<Workflow[], OrganisationError>> {
    return this.uow.run(async (tx) => ok([...DEFAULT_WORKFLOWS, ...(await tx.workflows.list())]));
  }
}
