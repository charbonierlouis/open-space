import type { Agent } from "../domain/agent";
import { uniqueAgentName } from "../domain/agent-naming";
import type { Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import { findRecruitmentProfile } from "../domain/recruitment-catalogue";
import { ensureSeatAvailable } from "../domain/staffing";
import type { OrganisationApi } from "./organisation-api";

/** Échec d'un recrutement, affichable par l'Agence. */
export type HireFromCatalogueFailure =
  | { readonly kind: "unknown_profile" }
  /** Refus du domaine (bureau plein) ou de l'API ; `code` vaut par exemple `office_full`. */
  | {
      readonly kind: "rejected";
      readonly code: string;
      readonly message: string;
      readonly field?: string;
    }
  | { readonly kind: "unavailable" }
  /** Les données ne sont pas prêtes (chargement, indisponibles) : aucun appel n'a été fait. */
  | { readonly kind: "not_ready" };

export interface HireFromCatalogueInput {
  readonly profileId: string;
  readonly office: Office;
  /** Agents actuellement dans ce bureau (effectif et noms déjà pris). */
  readonly agents: readonly Agent[];
}

/**
 * Cas d'usage (navigateur) : recruter un profil du catalogue dans un bureau. Le domaine donne le
 * nom (unique dans le bureau) et filtre le bureau plein sans aller-retour ; l'API reste l'autorité.
 * L'agent prend le premier poste libre (le poste exact n'est pas choisi).
 */
export class HireFromCatalogue {
  constructor(private readonly api: OrganisationApi) {}

  async execute({
    profileId,
    office,
    agents,
  }: HireFromCatalogueInput): Promise<Result<Agent, HireFromCatalogueFailure>> {
    const profile = findRecruitmentProfile(profileId);
    if (!profile) return err({ kind: "unknown_profile" });
    const colleagues = agents.filter((agent) => agent.officeId === office.id);
    const seat = ensureSeatAvailable(office, colleagues.length);
    if (!seat.ok) {
      return err({ kind: "rejected", code: seat.error.code, message: seat.error.message });
    }
    const name = uniqueAgentName(
      profile.draft.name,
      colleagues.map((agent) => agent.name),
    );
    const hired = await this.api.hireAgent({ ...profile.draft, name, officeId: office.id });
    if (hired.ok) return ok(hired.value);
    const failure = hired.error;
    if (failure.kind === "unavailable") return err(failure);
    return err({
      kind: "rejected",
      code: failure.code,
      message: failure.message,
      ...(failure.field === undefined ? {} : { field: failure.field }),
    });
  }
}
