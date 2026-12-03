import { claimLegacyCompany, createCompany, type Company } from "../domain/company";
import { conflict, unauthenticated, type OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { CurrentUser } from "./current-user";
import { FoundCompany } from "./found-company";
import {
  CeoOfficeExistsError,
  type Clock,
  type CompanyTransaction,
  type CompanyUnitOfWork,
  type IdGenerator,
} from "./ports";

/** Comment l'entreprise a été obtenue : retrouvée, créée vide, ou héritée des données d'avant les comptes. */
export type CompanyOutcome = "existing" | "created" | "claimed_legacy";

export interface ResolvedCompany {
  readonly company: Company;
  readonly outcome: CompanyOutcome;
}

/** Politique de résolution, fournie par la racine de composition selon la source d'identité. */
export interface ResolveCompanyPolicy {
  /**
   * L'entreprise héritée (données d'avant les comptes) peut-elle être rattachée à ce compte ?
   * Vrai pour les vrais comptes Clerk ; faux pour l'utilisateur de développement, qui reçoit sa
   * propre entreprise et laisse l'héritage au premier vrai compte.
   */
  readonly mayClaimLegacy: boolean;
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
  private readonly found: FoundCompany;

  constructor(
    private readonly companies: CompanyUnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly policy: ResolveCompanyPolicy,
  ) {
    this.found = new FoundCompany(ids, clock);
  }

  async execute(user: CurrentUser | null): Promise<Result<ResolvedCompany, OrganisationError>> {
    if (user === null || user.userId.trim() === "") return unauthenticated();
    const { userId } = user;
    const known = await this.companies.run(({ companies }) => companies.findByOwner(userId));
    if (known) return ok({ company: known, outcome: "existing" });

    try {
      return await this.companies.run((tx) => this.resolveIn(tx, userId));
    } catch (error) {
      // Filet d'une fondation concurrente : l'exception a annulé la transaction (rien n'est écrit).
      if (error instanceof CeoOfficeExistsError)
        return conflict("ceo_office_exists", error.message);
      throw error;
    }
  }

  private async resolveIn(
    tx: CompanyTransaction,
    userId: string,
  ): Promise<Result<ResolvedCompany, OrganisationError>> {
    const { companies } = tx;
    await companies.lockResolution();
    const raced = await companies.findByOwner(userId);
    if (raced) return ok({ company: raced, outcome: "existing" });

    const now = this.clock.now();
    const legacy = this.policy.mayClaimLegacy ? await companies.findUnowned() : null;
    if (legacy) {
      const claimed = claimLegacyCompany(legacy, userId, now);
      if (!claimed.ok) return claimed;
      await companies.save(claimed.value);
      return ok({ company: claimed.value, outcome: "claimed_legacy" });
    }
    const created = createCompany({ id: this.ids.newId(), now }, { ownerUserId: userId });
    if (!created.ok) return created;
    // Entreprise, bureau du CEO et CEO : une seule transaction.
    const founded = await this.found.executeIn(tx, created.value);
    if (!founded.ok) return founded;
    return ok({ company: created.value, outcome: "created" });
  }
}
