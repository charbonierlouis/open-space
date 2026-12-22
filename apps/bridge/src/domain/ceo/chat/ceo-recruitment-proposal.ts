import { MAX_CEO_REASON_LENGTH, type CeoRecruitmentProposal } from "@open-space/shared/domain";
import type { CeoChatContext } from "./ceo-chat-request";
import { boundedText } from "./ceo-proposal";

export type CeoRecruitmentProposalValidation =
  | { ok: true; proposal: CeoRecruitmentProposal }
  /** `message` : texte du bridge (rendu au modèle), qui ne reprend jamais la valeur fournie. */
  | { ok: false; message: string };

const refuse = (message: string): CeoRecruitmentProposalValidation => ({ ok: false, message });

/**
 * Valide la proposition de recrutement (non fiable) rendue par le modèle : profil parmi les profils
 * recrutables du contexte, bureau du contexte avec une place libre, raison bornée et neutralisée.
 * Des places inconnues valent un refus. Les champs superflus sont retirés ; le serveur revalide au
 * clic.
 */
export function validateCeoRecruitmentProposal(
  raw: unknown,
  context: CeoChatContext,
): CeoRecruitmentProposalValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse("la proposition n'est pas un objet");
  }
  const fields = raw as Record<string, unknown>;
  const reason = boundedText(fields.reason, MAX_CEO_REASON_LENGTH, {
    keepNewlines: true,
    required: true,
  });
  if (reason === null) return refuse("raison absente ou hors bornes");
  const profile = context.recruitableProfiles?.find(
    (candidate) => candidate.profileId === fields.profileId,
  );
  if (!profile) return refuse("ce profil n'est pas recrutable (inconnu ou déjà embauché)");
  const office = context.offices.find((candidate) => candidate.officeId === fields.officeId);
  if (!office) return refuse("le bureau choisi n'existe pas");
  if (office.seats === undefined || office.headcount === undefined) {
    return refuse("les places de ce bureau sont inconnues");
  }
  if (office.headcount >= office.seats) return refuse("le bureau choisi est plein");
  return {
    ok: true,
    proposal: {
      kind: "recruitment",
      profileId: profile.profileId,
      officeId: office.officeId,
      reason,
    },
  };
}
