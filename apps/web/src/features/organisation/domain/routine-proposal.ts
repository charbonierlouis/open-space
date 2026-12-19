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
import { validateSchedule, type RoutineSchedule } from "./routine-schedule";
import { canonicalTimeZone } from "./routine-time";
import { validateTaskDraft } from "./task";

// Proposition de routine du CEO dans la discussion (#223) : même mécanique que la proposition de
// tâche (`task-proposal.ts`). Le texte vient du modèle : non fiable, borné ici. Une proposition ne
// crée rien ; la routine n'existe qu'après le clic (voir `AcceptMessageProposal`). Fin et rattrapage
// ne sont pas proposés : la routine créée a `endsAt: null` et `missedPolicy: "run_once"`.

/** Les seuls plannings proposables ; `once` et `cron` restent réservés à la fenêtre « Routines ». */
const PROPOSABLE_KINDS: readonly RoutineSchedule["kind"][] = ["daily", "weekly", "monthly"];

export interface RoutineProposalDraft {
  readonly title: string;
  readonly description?: string | null;
  readonly officeId: Id;
  readonly agentId: Id;
  readonly schedule: RoutineSchedule;
  readonly timeZone: string;
  readonly reason: string;
}

/** Proposition validée : planning normalisé, fuseau canonique, description absente = `null`. */
export interface RoutineProposal {
  readonly title: string;
  readonly description: string | null;
  readonly officeId: Id;
  readonly agentId: Id;
  readonly schedule: RoutineSchedule;
  readonly timeZone: string;
  readonly reason: string;
}

type OfficeRef = Pick<Office, "id">;
type AgentRef = Pick<Agent, "id" | "kind" | "officeId">;

/**
 * Valide une proposition de routine. `office` et `agent` sont ceux de l'entreprise (`null` :
 * introuvables, donc `unknown_reference`) ; l'agent appartient au bureau proposé et n'est pas le CEO.
 * Planning (`validateSchedule`, autorité finale), fuseau IANA, titre, consigne et raison sont bornés.
 */
export function createRoutineProposal(
  draft: RoutineProposalDraft,
  office: OfficeRef | null,
  agent: AgentRef | null,
): Result<RoutineProposal, OrganisationError> {
  if (!office || office.id !== draft.officeId) {
    return unknownReference("officeId", "Bureau introuvable.");
  }
  if (!agent || agent.id !== draft.agentId) {
    return unknownReference("agentId", "Agent introuvable.");
  }
  if (isCeoAgent(agent)) {
    return invalid("agentId", "Le CEO ne se propose pas de routine à lui-même.");
  }
  if (agent.officeId !== office.id) {
    return conflict("agent_not_in_office", "L'agent n'appartient pas au bureau proposé.");
  }
  const description = draft.description?.trim() ? draft.description : "";
  if (description.length > MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH) {
    return invalid(
      "description",
      `La consigne ne doit pas dépasser ${MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH} caractères.`,
    );
  }
  const text = validateTaskDraft({ title: draft.title, description });
  if (!text.ok) return text;
  if (!PROPOSABLE_KINDS.includes(draft.schedule?.kind)) {
    return invalid(
      "schedule",
      "Seuls les plannings quotidien, hebdomadaire et mensuel sont proposés.",
    );
  }
  const schedule = validateSchedule(draft.schedule);
  if (!schedule.ok) return schedule;
  const timeZone = typeof draft.timeZone === "string" ? canonicalTimeZone(draft.timeZone) : null;
  if (timeZone === null) {
    return invalid("timeZone", "Fuseau horaire inconnu (attendu : un identifiant IANA).");
  }
  const reason = draft.reason.trim();
  if (reason.length < 1 || reason.length > MAX_CEO_REASON_LENGTH) {
    return invalid("reason", `La raison doit contenir de 1 à ${MAX_CEO_REASON_LENGTH} caractères.`);
  }
  return ok({
    title: text.value.title ?? draft.title,
    description: description === "" ? null : description,
    officeId: office.id,
    agentId: agent.id,
    schedule: schedule.value,
    timeZone,
    reason,
  });
}
