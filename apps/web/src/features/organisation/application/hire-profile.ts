import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { mergeCatalogue } from "../domain/custom-profile";
import { unknownReference, type OrganisationError } from "../domain/errors";
import { modelChoiceToModel } from "../domain/model-choice";
import { hireDraftOf, type RecruitmentProfile } from "../domain/recruitment-catalogue";
import type { Result } from "../domain/result";
import { HireAgent, type HireAgentInput } from "./hire-agent";
import type { Clock, IdGenerator, OrganisationUnitOfWork } from "./ports";

export interface HireProfileInput {
  readonly profileId: string;
  readonly officeId: Id;
  /** Modèle choisi (alias, ou `""` pour celui du compte) ; absent : le modèle conseillé du profil. */
  readonly model?: string;
}

/** Fiche d'embauche d'un profil dans un bureau ; sans `model`, le modèle conseillé du profil. */
export const profileHire = (
  profile: RecruitmentProfile,
  officeId: Id,
  model?: string,
): HireAgentInput => ({
  ...hireDraftOf(profile),
  profileId: profile.id,
  model: model ?? modelChoiceToModel(profile.recommendedModel),
  officeId,
});

/**
 * Cas d'usage : recruter un profil (catalogue intégré ou profil personnalisé de l'entreprise) dans un
 * bureau (#299). Le navigateur n'envoie que l'identifiant du profil : c'est le serveur qui résout le
 * profil et construit la fiche (nom, métier, consignes, capacités, couleur), jamais le client. L'agent
 * garde le profil d'origine ; un profil déjà embauché dans l'entreprise est refusé
 * (`profile_already_hired`, voir `HireAgent`). Résolution et embauche partagent une transaction.
 */
export class HireProfile {
  private readonly hireAgent: HireAgent;

  constructor(
    private readonly uow: OrganisationUnitOfWork,
    ids: IdGenerator,
    clock: Clock,
  ) {
    this.hireAgent = new HireAgent(uow, ids, clock);
  }

  execute(input: HireProfileInput): Promise<Result<Agent, OrganisationError>> {
    return this.uow.run(async (tx) => {
      const catalogue = mergeCatalogue(await tx.customProfiles.list());
      const profile = catalogue.find((candidate) => candidate.id === input.profileId);
      if (!profile) return unknownReference("profileId", "Profil introuvable.");
      return this.hireAgent.executeIn(tx, profileHire(profile, input.officeId, input.model));
    });
  }
}
