import type { Id } from "@open-space/shared/domain";
import { canAccess, updateCompany, type Company, type CompanyChanges } from "../domain/company";
import { notFound, unauthenticated, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { CurrentUser } from "./current-user";
import type { Clock, CompanyUnitOfWork } from "./ports";

/**
 * Cas d'usage : renomme une entreprise (dès la première connexion, pour remplacer le nom par défaut)
 * et/ou règle « Laisser le CEO confier directement » (#88) et le nombre maximal d'agents au travail
 * (#409), en une seule transaction et sous le verrou de l'entreprise. Celle d'un autre utilisateur
 * est introuvable (`not_found`, jamais un refus : on ne révèle pas qu'elle existe).
 */
export class UpdateCompany {
  constructor(
    private readonly companies: CompanyUnitOfWork,
    private readonly clock: Clock,
  ) {}

  execute(
    user: CurrentUser | null,
    companyId: Id,
    changes: CompanyChanges,
  ): Promise<Result<Company, OrganisationError>> {
    if (user === null) return Promise.resolve(unauthenticated());
    return this.companies.run(async ({ companies }) => {
      const company = await companies.getForUpdate(companyId);
      if (!company || !canAccess(company, user.userId)) {
        return notFound("Entreprise introuvable.");
      }
      const updated = updateCompany(company, changes, this.clock.now());
      if (!updated.ok) return updated;
      await companies.save(updated.value);
      return ok(updated.value);
    });
  }
}
