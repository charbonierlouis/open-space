import type { OrganisationError } from "../domain/errors";
import type { Office } from "../domain/office";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : les bureaux, dans l'ordre de création. */
export class ListOffices {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<Office[], OrganisationError>> {
    return this.uow.run(async (tx) => ok(await tx.offices.list()));
  }
}
