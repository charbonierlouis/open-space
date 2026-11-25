import { notFound, type OrganisationError } from "../domain/errors";
import type { Office } from "../domain/office";
import { ok, type Result } from "../domain/result";
import type { Id } from "@open-space/shared/domain";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : un bureau par identifiant. */
export class GetOffice {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(officeId: Id): Promise<Result<Office, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const office = await tx.offices.get(officeId);
      return office ? ok(office) : notFound("Bureau introuvable.");
    });
  }
}
