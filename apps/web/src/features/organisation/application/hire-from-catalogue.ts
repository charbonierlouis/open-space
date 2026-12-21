import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import { modelChoiceToModel, type ModelChoice } from "../domain/model-choice";
import { findRecruitmentProfile, type RecruitmentProfile } from "../domain/recruitment-catalogue";
import { ensureProfileNotHired, ensureSeatAvailable } from "../domain/staffing";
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
  /** Agents actuellement dans ce bureau (effectif). */
  readonly agents: readonly Agent[];
  /** Modèle choisi (#125) ; absent : le modèle conseillé du profil. */
  readonly model?: ModelChoice;
}

/**
 * Cas d'usage (navigateur) : recruter un profil du catalogue dans un bureau. Le domaine filtre
 * le bureau plein sans aller-retour ; l'API reste l'autorité (dont le nom unique, suffixé par le serveur).
 * L'agent prend le premier poste libre (le poste exact n'est pas choisi).
 */
export class HireFromCatalogue {
  constructor(private readonly api: OrganisationApi) {}

  /** Un profil créé par l'utilisateur se lit côté entreprise. */
  private async findCustomProfile(
    profileId: string,
  ): Promise<RecruitmentProfile | undefined | "unavailable"> {
    const catalogue = await this.api.listCatalogue();
    if (!catalogue.ok) return "unavailable";
    return catalogue.value.find((profile) => profile.id === profileId);
  }

  async execute({
    profileId,
    office,
    agents,
    model,
  }: HireFromCatalogueInput): Promise<Result<Agent, HireFromCatalogueFailure>> {
    // Catalogue intégré : lecture synchrone (aucun délai avant l'appel, l'ordre des courses est inchangé).
    const profile = findRecruitmentProfile(profileId) ?? (await this.findCustomProfile(profileId));
    if (profile === "unavailable") return err({ kind: "unavailable" });
    if (!profile) return err({ kind: "unknown_profile" });
    // Un profil ne s'embauche qu'une fois par entreprise (#299) : refus sans aller-retour (le serveur reste l'autorité).
    const present = ensureProfileNotHired(profile.id, agents);
    if (!present.ok) {
      return err({ kind: "rejected", code: present.error.code, message: present.error.message });
    }
    const colleagues = agents.filter((agent) => agent.officeId === office.id);
    const seat = ensureSeatAvailable(office, colleagues.length);
    if (!seat.ok) {
      return err({ kind: "rejected", code: seat.error.code, message: seat.error.message });
    }
    // Nom de base : le serveur (autorité, sous verrou) choisit le suffixe d'après ses propres agents.
    const hired = await this.api.hireAgent({
      profileId: profile.id,
      model: modelChoiceToModel(model ?? profile.recommendedModel),
      officeId: office.id,
    });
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
