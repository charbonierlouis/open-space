import { claimLegacyCompany, createCompany, type Company } from "../domain/company";
import { unauthenticated, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { CurrentUser } from "./current-user";
import type { Clock, CompanyUnitOfWork, IdGenerator } from "./ports";

/** Comment l'entreprise a été obtenue : retrouvée, créée vide, ou héritée des données d'avant les comptes. */
export type CompanyOutcome = "existing" | "created" | "claimed_legacy";

export interface ResolvedCompany {
  readonly company: Company;
  readonly outcome: CompanyOutcome;
}

/**
 * Cas d'usage : l'entreprise de l'utilisateur courant. Reçoit l'identité (`null` : pas de session,
 * `unauthenticated`).
 *
 * - Reconnexion : voie rapide, une lecture, aucun verrou.
 * - Première connexion : sous le verrou de résolution, on relit (une connexion simultanée a pu la
 *   créer), puis on rattache l'entreprise héritée si elle existe encore (le premier compte
 *   l'obtient, jamais deux), sinon on crée une entreprise vide.
 */
export class ResolveCompany {
  constructor(
    private readonly companies: CompanyUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(user: CurrentUser | null): Promise<Result<ResolvedCompany, OrganisationError>> {
    if (user === null || user.userId.trim() === "") return unauthenticated();
    const { userId } = user;
    const known = await this.companies.run(({ companies }) => companies.findByOwner(userId));
    if (known) return ok({ company: known, outcome: "existing" });

    return this.companies.run(
      async ({ companies }): Promise<Result<ResolvedCompany, OrganisationError>> => {
        await companies.lockResolution();
        const raced = await companies.findByOwner(userId);
        if (raced) return ok({ company: raced, outcome: "existing" });

        const now = this.clock.now();
        const legacy = await companies.findUnowned();
        if (legacy) {
          const claimed = claimLegacyCompany(legacy, userId, now);
          if (!claimed.ok) return claimed;
          await companies.save(claimed.value);
          return ok({ company: claimed.value, outcome: "claimed_legacy" });
        }
        const created = createCompany({ id: this.ids.newId(), now }, { ownerUserId: userId });
        if (!created.ok) return created;
        await companies.save(created.value);
        return ok({ company: created.value, outcome: "created" });
      },
    );
  }
}
