import { createLegacyCompany, type Company } from "../domain/company";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, CompanyUnitOfWork, IdGenerator } from "./ports";

/**
 * Cas d'usage (CLI de seed) : l'entreprise « héritée », sans propriétaire, qui sera rattachée au
 * premier compte qui se connecte. Renvoie celle qui existe, sinon en crée une. Rejouable.
 */
export class EnsureLegacyCompany {
  constructor(
    private readonly companies: CompanyUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<Result<{ company: Company; created: boolean }, OrganisationError>> {
    return this.companies.run(async ({ companies }) => {
      await companies.lockResolution();
      const existing = await companies.findUnowned();
      if (existing) return ok({ company: existing, created: false });
      const company = createLegacyCompany({ id: this.ids.newId(), now: this.clock.now() });
      await companies.save(company);
      return ok({ company, created: true });
    });
  }
}
