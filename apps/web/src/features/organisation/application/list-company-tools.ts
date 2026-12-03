import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { ToolRef } from "../domain/tool";
import type { OrganisationUnitOfWork } from "./ports";

/** Cas d'usage : les outils de l'entreprise (`GET /api/company/tools`), par identifiant. */
export class ListCompanyTools {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<ToolRef[], OrganisationError>> {
    return this.uow.run(async (tx) => ok(await tx.tools.list()));
  }
}
