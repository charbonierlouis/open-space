import { mergeCatalogue } from "../domain/custom-profile";
import type { OrganisationError } from "../domain/errors";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import { ok, type Result } from "../domain/result";
import type { OrganisationUnitOfWork } from "./ports";

/** Requête : le catalogue fusionné (catalogue intégré, puis profils personnels de l'entreprise). */
export class ListCatalogue {
  constructor(private readonly uow: OrganisationUnitOfWork) {}

  execute(): Promise<Result<RecruitmentProfile[], OrganisationError>> {
    return this.uow.run(async (tx) => ok(mergeCatalogue(await tx.customProfiles.list())));
  }
}
