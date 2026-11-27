import type { OrganisationApiFailure } from "../application/organisation-api";
import type { CustomProfileDraft } from "../domain/custom-profile";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import { err, ok, type Result } from "../domain/result";

type Created = Result<RecruitmentProfile, OrganisationApiFailure>;
type Catalogue = Result<readonly RecruitmentProfile[], OrganisationApiFailure>;

/** « Mes agents » : liste prête, ou erreur de lecture avec son « Réessayer » (jamais une liste vide muette). */
export type CustomListState =
  | { readonly status: "ready"; readonly profiles: readonly RecruitmentProfile[] }
  | { readonly status: "error"; readonly message: string; readonly retryLabel: string };

export function listFromRead(read: Catalogue): CustomListState {
  if (!read.ok) {
    return {
      status: "error",
      message: "Vos agents n'ont pas pu être chargés.",
      retryLabel: "Réessayer",
    };
  }
  return { status: "ready", profiles: read.value.filter((profile) => profile.createdByUser) };
}

/**
 * Issue d'une création. Sur un échec « indisponible » (délai dépassé, 5xx), la création a pu aboutir :
 * si la relecture montre un nouveau profil identique au brouillon, c'est un succès.
 */
export function settleCreation(
  created: Created,
  draft: CustomProfileDraft,
  current: readonly RecruitmentProfile[],
  reread: Catalogue | null,
): { readonly result: Created; readonly profiles: readonly RecruitmentProfile[] } {
  if (created.ok) return { result: created, profiles: [...current, created.value] };
  if (created.error.kind !== "unavailable" || reread === null || !reread.ok) {
    return { result: created, profiles: current };
  }
  const profiles = reread.value.filter((profile) => profile.createdByUser);
  const known = new Set(current.map((profile) => profile.id));
  const appeared = profiles.find(
    (profile) =>
      !known.has(profile.id) &&
      profile.draft.name === draft.name.trim() &&
      profile.jobTitle === draft.jobTitle.trim() &&
      profile.draft.systemPrompt === draft.instructions.trim(),
  );
  return { result: appeared ? ok(appeared) : err(created.error), profiles };
}
