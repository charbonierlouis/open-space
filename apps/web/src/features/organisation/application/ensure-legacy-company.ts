import { createLegacyCompany, type Company } from "../domain/company";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import { FoundCompany } from "./found-company";
import type { Clock, CompanyUnitOfWork, IdGenerator } from "./ports";

/** Ce que le seed a trouvé : une entreprise créée, une entreprise héritée réutilisée, ou rien à faire. */
export type EnsureLegacyOutcome = "created" | "reused" | "none";

/**
 * Cas d'usage (CLI de seed) : l'entreprise « héritée », sans propriétaire, qui sera rattachée au
 * premier vrai compte. Rejouable, sans jamais ajouter une seconde entreprise héritée :
 * - base sans entreprise : en crée une ;
 * - une entreprise héritée sans propriétaire existe : la réutilise ;
 * - toutes les entreprises ont un propriétaire : ne crée rien (`none`), l'appelant le dit.
 */
export class EnsureLegacyCompany {
  private readonly found: FoundCompany;

  constructor(
    private readonly companies: CompanyUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {
    this.found = new FoundCompany(ids, clock);
  }

  execute(): Promise<
    Result<{ company: Company | null; outcome: EnsureLegacyOutcome }, OrganisationError>
  > {
    return this.companies.run(async (tx) => {
      const { companies } = tx;
      await companies.lockResolution();
      const existing = await companies.findUnowned();
      if (existing) return ok({ company: existing, outcome: "reused" });
      if ((await companies.count()) > 0) return ok({ company: null, outcome: "none" });
      const company = createLegacyCompany({ id: this.ids.newId(), now: this.clock.now() });
      const founded = await this.found.executeIn(tx, company);
      if (!founded.ok) return founded;
      return ok({ company, outcome: "created" });
    });
  }
}
