import type { Company } from "../domain/company";
import { engageCeo, openCeoOffice } from "../domain/ceo";
import type { OrganisationError } from "../domain/errors";
import { ok, type Result } from "../domain/result";
import type { Clock, CompanyTransaction, IdGenerator } from "./ports";

/**
 * Cas d'usage : fonde une entreprise. Toute entreprise a son bureau du CEO et son agent CEO dès sa
 * création (#87) ; ce cas d'usage les écrit avec l'entreprise, dans la transaction de l'appelant :
 * tout est validé, ou rien.
 *
 * C'est le point d'extension des créations d'entreprise : la résolution du compte (entreprise vide)
 * et le seed l'appellent, et la création depuis un modèle (#84) l'appellera de même, puis ajoutera
 * dans la MÊME transaction les bureaux et agents du modèle (le bureau du CEO occupe déjà
 * l'emplacement réservé : les bureaux du modèle se placent autour). Le bureau du CEO n'existe nulle
 * part ailleurs : aucun modèle ne le décrit.
 */
export class FoundCompany {
  constructor(
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async executeIn(
    tx: CompanyTransaction,
    company: Company,
  ): Promise<Result<void, OrganisationError>> {
    const now = this.clock.now();
    const { offices, agents } = tx.inCompany(company.id);
    // Tout est validé avant la première écriture : un refus n'écrit rien (l'unité de travail des
    // entreprises ne s'annule que sur une exception). Un emplacement pris en concurrence lèverait
    // `SlotTakenError` : la transaction est annulée.
    const office = openCeoOffice({ id: this.ids.newId(), now }, await offices.list());
    if (!office.ok) return office;
    await tx.companies.save(company);
    await offices.save(office.value);
    await agents.save(engageCeo({ id: this.ids.newId(), now }, office.value));
    return ok(undefined);
  }
}
