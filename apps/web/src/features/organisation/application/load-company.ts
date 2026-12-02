import type { Id } from "@open-space/shared/domain";
import type { Result } from "../domain/result";
import { ok } from "../domain/result";
import type { CompanyApi, CompanyApiFailure, CompanyView } from "./company-api";
import type { WelcomeMemory } from "./welcome-memory";

/** Accueil à faire à la première connexion : entreprise vide créée, ou données d'avant les comptes rattachées. */
export type Welcome = "created" | "claimed_legacy";

export interface LoadedCompany {
  readonly company: CompanyView;
  /** `null` : rien à annoncer (reconnexion, ou annonce déjà faite sur cet appareil). */
  readonly welcome: Welcome | null;
}

/**
 * Retrouve l'entreprise de la session au chargement (premier appel de l'API : à la première
 * connexion, il crée l'entreprise vide ou rattache celle d'avant les comptes) et décide s'il faut
 * l'annoncer.
 */
export class LoadCompany {
  constructor(
    private readonly api: CompanyApi,
    private readonly memory: WelcomeMemory,
  ) {}

  async execute(): Promise<Result<LoadedCompany, CompanyApiFailure>> {
    const access = await this.api.current();
    if (!access.ok) return access;
    const { company, outcome } = access.value;
    if (outcome === "existing" || this.memory.wasAnnounced(company.id)) {
      return ok({ company, welcome: null });
    }
    return ok({ company, welcome: outcome });
  }

  /** La fenêtre d'accueil a été vue : elle ne reviendra pas pour cette entreprise sur cet appareil. */
  acknowledge(companyId: Id): void {
    this.memory.markAnnounced(companyId);
  }
}
