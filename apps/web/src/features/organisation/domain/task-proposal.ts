import {
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_REASON_LENGTH,
  type Id,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { isCeoAgent } from "./ceo";
import { conflict, invalid, unknownReference, type OrganisationError } from "./errors";
import type { Office } from "./office";
import { ok, type Result } from "./result";
import type { RecruitmentProposal } from "./recruitment-proposal";
import type { RoutineProposal } from "./routine-proposal";
import { validateTaskDraft } from "./task";

// Proposition de tâche du CEO dans la discussion (#126) : objet-valeur validé côté serveur. Le texte
// vient du modèle (via le bridge et le navigateur) : non fiable, borné ici, affiché en texte brut.
// Une proposition ne crée rien ; la tâche n'existe qu'après le clic de l'utilisateur (voir
// `AcceptTaskProposal`).

export interface TaskProposalDraft {
  readonly title: string;
  readonly description?: string | null;
  readonly officeId: Id;
  readonly agentId: Id;
  readonly reason: string;
}

/** Proposition validée : titre et raison rognés, description absente = `null`. */
export interface TaskProposal {
  readonly title: string;
  readonly description: string | null;
  readonly officeId: Id;
  readonly agentId: Id;
  readonly reason: string;
}

/** Sort d'une proposition de tâche : en attente, acceptée (avec la tâche créée) ou refusée. */
export type ProposalDecision =
  | { readonly status: "pending" }
  | { readonly status: "accepted"; readonly taskId: Id; readonly at: number }
  | { readonly status: "declined"; readonly at: number };

/** Sort d'une proposition de routine (#223) : comme `ProposalDecision`, avec la routine créée. */
export type RoutineProposalDecision =
  | { readonly status: "pending" }
  | { readonly status: "accepted"; readonly routineId: Id; readonly at: number }
  | { readonly status: "declined"; readonly at: number };

/**
 * Sort d'une proposition de recrutement (#302). `agentName` : le nom final, rendu unique par le
 * serveur ; il reste affichable même si l'agent est renommé ou congédié ensuite.
 */
export type RecruitmentProposalDecision =
  | { readonly status: "pending" }
  | {
      readonly status: "accepted";
      readonly agentId: Id;
      readonly agentName: string;
      readonly at: number;
    }
  | { readonly status: "declined"; readonly at: number };

/**
 * Proposition portée par un message du CEO, avec son sort. La clé donne la sorte (`task`, `routine`
 * ou `recruitment`) : les lignes déjà écrites restent lisibles telles quelles.
 */
export type MessageProposal =
  | { readonly task: TaskProposal; readonly decision: ProposalDecision }
  | { readonly routine: RoutineProposal; readonly decision: RoutineProposalDecision }
  | {
      readonly recruitment: RecruitmentProposal;
      readonly decision: RecruitmentProposalDecision;
    };

/** Contenu d'une proposition validée, avant qu'elle ait un sort. */
export type ProposalContent = TaskProposal | RoutineProposal | RecruitmentProposal;

/** Range une proposition validée sous la clé de sa sorte, en attente de décision. */
export function pendingMessageProposal(proposal: ProposalContent): MessageProposal {
  const decision = { status: "pending" } as const;
  if ("profileId" in proposal) return { recruitment: proposal, decision };
  if ("schedule" in proposal) return { routine: proposal, decision };
  return { task: proposal, decision };
}

const RECRUITMENT_OUTCOME = { pending: "en attente", accepted: "accepté", declined: "refusé" };

/**
 * Rappel d'un recrutement proposé et de son sort, en texte : le CEO le lit dans l'historique et le
 * résumé (la trace structurée du protocole exige un agent, qu'un recrutement n'a pas encore).
 */
export const recruitmentRecall = ({
  recruitment,
  decision,
}: Extract<MessageProposal, { recruitment: unknown }>): string =>
  `[recrutement proposé « ${recruitment.jobTitle} » : ${RECRUITMENT_OUTCOME[decision.status]}]`;

/** Sorte, titre et agent d'une tâche ou d'une routine proposée (contexte donné au CEO, historique). */
export function proposalSummary(proposal: Exclude<MessageProposal, { recruitment: unknown }>): {
  readonly kind: "task" | "routine";
  readonly title: string;
  readonly agentId: Id;
} {
  return "routine" in proposal
    ? { kind: "routine", title: proposal.routine.title, agentId: proposal.routine.agentId }
    : { kind: "task", title: proposal.task.title, agentId: proposal.task.agentId };
}

type OfficeRef = Pick<Office, "id">;
type AgentRef = Pick<Agent, "id" | "kind" | "officeId">;

/**
 * Valide une proposition. `office` et `agent` sont ceux de l'entreprise (`null` : introuvables dans
 * l'entreprise, donc `unknown_reference`) ; l'agent doit appartenir au bureau proposé
 * (`agent_not_in_office`) et ne pas être le CEO. Titre et description suivent les bornes d'une tâche.
 */
export function createTaskProposal(
  draft: TaskProposalDraft,
  office: OfficeRef | null,
  agent: AgentRef | null,
): Result<TaskProposal, OrganisationError> {
  if (!office || office.id !== draft.officeId) {
    return unknownReference("officeId", "Bureau introuvable.");
  }
  if (!agent || agent.id !== draft.agentId) {
    return unknownReference("agentId", "Agent introuvable.");
  }
  if (isCeoAgent(agent)) {
    return invalid("agentId", "Le CEO ne se propose pas de tâche à lui-même.");
  }
  if (agent.officeId !== office.id) {
    return conflict("agent_not_in_office", "L'agent n'appartient pas au bureau proposé.");
  }
  const description = draft.description?.trim() ? draft.description : "";
  if (description.length > MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH) {
    return invalid(
      "description",
      `La description ne doit pas dépasser ${MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH} caractères.`,
    );
  }
  const task = validateTaskDraft({ title: draft.title, description });
  if (!task.ok) return task;
  const reason = draft.reason.trim();
  if (reason.length < 1 || reason.length > MAX_CEO_REASON_LENGTH) {
    return invalid("reason", `La raison doit contenir de 1 à ${MAX_CEO_REASON_LENGTH} caractères.`);
  }
  return ok({
    title: task.value.title ?? draft.title,
    description: description === "" ? null : description,
    officeId: office.id,
    agentId: agent.id,
    reason,
  });
}
