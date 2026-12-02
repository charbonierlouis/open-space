import type { Id } from "@open-space/shared/domain";
import { canAccess, renameCompany, type Company } from "../domain/company";
import { notFound, unauthenticated, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { CurrentUser } from "./current-user";
import type { Clock, CompanyUnitOfWork } from "./ports";

/**
 * Cas d'usage : renomme une entreprise (utilisé dès la première connexion pour remplacer le nom par
 * défaut). L'entreprise d'un autre utilisateur est introuvable (`not_found`, jamais un refus : on ne
 * révèle pas qu'elle existe).
 */
export class RenameCompany {
  constructor(
    private readonly companies: CompanyUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    user: CurrentUser | null,
    companyId: Id,
    name: string,
  ): Promise<Result<Company, OrganisationError>> {
    if (user === null) return Promise.resolve(unauthenticated());
    return this.companies.run(async ({ companies }) => {
      const company = await companies.get(companyId);
      if (!company || !canAccess(company, user.userId)) {
        return notFound("Entreprise introuvable.");
      }
      const renamed = renameCompany(company, name, this.clock.now());
      if (!renamed.ok) return renamed;
      await companies.save(renamed.value);
      return ok(renamed.value);
    });
  }
}
