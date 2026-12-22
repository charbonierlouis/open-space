import { MAX_CEO_REASON_LENGTH, type Id } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { ensureOfficeAcceptsHires } from "./ceo";
import { invalid, unknownReference, type OrganisationError } from "./errors";
import type { Office } from "./office";
import { findRecruitmentProfile } from "./recruitment-catalogue";
import { ok, type Result } from "./result";
import { ensureProfileNotHired, ensureSeatAvailable } from "./staffing";

// Proposition de recrutement du CEO dans la discussion (#302) : un profil du catalogue intégré, un
// bureau et une raison (texte du modèle, non fiable, borné ici). Une proposition ne recrute personne ;
// l'agent n'existe qu'après le clic (voir `AcceptMessageProposal`), où tout est revalidé.

export interface RecruitmentProposalDraft {
  readonly profileId: string;
  readonly officeId: Id;
  readonly reason: string;
}

/** Proposition validée ; `jobTitle` : métier du catalogue au moment de la proposition (jamais du modèle). */
export interface RecruitmentProposal {
  readonly profileId: string;
  readonly jobTitle: string;
  readonly officeId: Id;
  readonly reason: string;
}

/**
 * Valide une proposition de recrutement. `office` est celui de l'entreprise (`null` : introuvable) et
 * `agents` tous ses agents : le bureau doit accepter les embauches et garder une place libre, le profil
 * ne doit être embauché nulle part. Les profils personnalisés ne sont pas proposables.
 */
export function createRecruitmentProposal(
  draft: RecruitmentProposalDraft,
  office: Pick<Office, "id" | "kind" | "seats"> | null,
  agents: readonly Pick<Agent, "officeId" | "profileId">[],
): Result<RecruitmentProposal, OrganisationError> {
  const profile = findRecruitmentProfile(draft.profileId);
  if (!profile) return unknownReference("profileId", "Profil introuvable.");
  if (!office || office.id !== draft.officeId) {
    return unknownReference("officeId", "Bureau introuvable.");
  }
  const open = ensureOfficeAcceptsHires(office);
  if (!open.ok) return open;
  const free = ensureProfileNotHired(profile.id, agents);
  if (!free.ok) return free;
  const headcount = agents.filter((agent) => agent.officeId === office.id).length;
  const seat = ensureSeatAvailable(office, headcount);
  if (!seat.ok) return seat;
  const reason = draft.reason.trim();
  if (reason.length < 1 || reason.length > MAX_CEO_REASON_LENGTH) {
    return invalid("reason", `La raison doit contenir de 1 à ${MAX_CEO_REASON_LENGTH} caractères.`);
  }
  return ok({ profileId: profile.id, jobTitle: profile.jobTitle, officeId: office.id, reason });
}
