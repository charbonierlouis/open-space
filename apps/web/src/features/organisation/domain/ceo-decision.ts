import type { CeoDecision, Id } from "@open-space/shared/domain";
import {
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REFORMULATED_PROMPT_LENGTH,
  MAX_CEO_SUGGESTED_ROLE_LENGTH,
} from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { isCeoAgent } from "./ceo";
import { conflict, invalid, unknownReference, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import type { CeoDecisionSource, Task, TaskCeoDecision } from "./task";

// Décision du CEO (#88) : objet-valeur validé côté serveur, puis « confier une tâche du CEO à un
// agent ». Le texte vient du modèle (via le bridge et le navigateur) : non fiable, borné ici avec
// les constantes du shared kernel, affiché en texte brut.

/**
 * Justification par défaut d'un choix manuel de l'utilisateur (`source: "user"`). Le texte ne
 * décide de rien : c'est `Task.ceoDecision.source` qui dit qui a choisi (sauf pour les traces
 * enregistrées avant ce champ, voir `readCeoDecisionSource`).
 */
export const USER_CHOICE_REASON = "Choix de l'utilisateur, à la place de la proposition du CEO.";

export type CeoAssignDecision = Extract<CeoDecision, { kind: "assign" }>;

/** Décision d'affectation et son auteur (`ceo` par défaut). */
export type CeoAssignment = CeoAssignDecision & { readonly source?: CeoDecisionSource };

/**
 * Source d'une trace lue en base. Les traces d'avant le champ `source` sont « ceo », sauf le choix
 * manuel d'alors : sa justification fixe et aucune consigne reformulée.
 */
export function readCeoDecisionSource(
  stored: Pick<TaskCeoDecision, "reason" | "reformulatedPrompt"> & {
    readonly source?: CeoDecisionSource;
  },
): CeoDecisionSource {
  if (stored.source !== undefined) return stored.source;
  return stored.reason === USER_CHOICE_REASON && stored.reformulatedPrompt === null
    ? "user"
    : "ceo";
}

type AgentRef = Pick<Agent, "id" | "kind" | "officeId">;

function boundedText(
  raw: string,
  field: string,
  label: string,
  max: number,
): Result<string, OrganisationError> {
  const text = raw.trim();
  return text.length < 1 || text.length > max
    ? invalid(field, `${label} : de 1 à ${max} caractères.`)
    : ok(text);
}

/**
 * Valide une décision et la normalise (textes rognés, consigne vide retirée).
 *  - `assign` : l'agent doit exister dans `agents` (ceux de l'entreprise), ne pas être le CEO et
 *    avoir un bureau (`unknown_reference`, `invalid`, `agent_not_in_office`) ;
 *  - `hire` : suggestion d'embauche, sans agent.
 * La justification n'est jamais vide.
 */
export function validateCeoDecision(
  decision: CeoDecision,
  agents: readonly AgentRef[],
): Result<CeoDecision, OrganisationError> {
  const reason = boundedText(decision.reason, "reason", "La justification", MAX_CEO_REASON_LENGTH);
  if (!reason.ok) return reason;
  if (decision.kind === "hire") {
    const role = boundedText(
      decision.suggestedRole,
      "suggestedRole",
      "Le rôle suggéré",
      MAX_CEO_SUGGESTED_ROLE_LENGTH,
    );
    if (!role.ok) return role;
    return ok({ kind: "hire", suggestedRole: role.value, reason: reason.value });
  }
  const prompt = decision.reformulatedPrompt?.trim() ?? "";
  if (prompt.length > MAX_CEO_REFORMULATED_PROMPT_LENGTH) {
    return invalid(
      "reformulatedPrompt",
      `La consigne reformulée ne doit pas dépasser ${MAX_CEO_REFORMULATED_PROMPT_LENGTH} caractères.`,
    );
  }
  const agent = agents.find((candidate) => candidate.id === decision.agentId);
  if (!agent) return unknownReference("agentId", "Agent introuvable dans l'entreprise.");
  if (isCeoAgent(agent)) {
    return invalid("agentId", "Le CEO ne peut pas se confier une tâche à lui-même.");
  }
  if (agent.officeId === null) {
    return conflict(
      "agent_not_in_office",
      "L'agent n'a pas de bureau : il ne peut pas recevoir de tâche.",
    );
  }
  return ok({
    kind: "assign",
    agentId: agent.id,
    reason: reason.value,
    ...(prompt === "" ? {} : { reformulatedPrompt: prompt }),
  });
}

/**
 * Confier une tâche du CEO à l'agent choisi : elle quitte le bureau du CEO pour celui de l'agent et
 * lui est attribuée, à faire (la répartition la réservera comme n'importe quelle tâche). La décision
 * est conservée dans `ceoDecision` ; la description de l'utilisateur n'est pas modifiée, la
 * consigne reformulée (si le CEO en a produit une) la remplace seulement dans le prompt de l'agent
 * (`taskPrompt`).
 *
 * Seul le CEO reformule : une consigne reformulée avec `source: "user"` est refusée (`invalid`).
 *
 * Refus : tâche qui n'est pas confiée au CEO (`task_not_with_ceo`), tâche qui n'est plus en attente
 * (`task_not_editable`), décision invalide (`validateCeoDecision`).
 *
 * Idempotente : rejouer la décision sur une tâche déjà confiée au même agent par le CEO renvoie la
 * tâche telle quelle (même objet), quel que soit son avancement.
 */
export function delegateCeoTask(
  task: Task,
  agents: readonly Agent[],
  decision: CeoAssignment,
  now: number,
): Result<Task, OrganisationError> {
  const source = decision.source ?? "ceo";
  if (source === "user" && (decision.reformulatedPrompt?.trim() ?? "") !== "") {
    return invalid(
      "reformulatedPrompt",
      "Seul le CEO reformule la consigne : pas de reformulation pour un choix de l'utilisateur.",
    );
  }
  const checked = validateCeoDecision(decision, agents);
  if (!checked.ok) return checked;
  const valid = checked.value as CeoAssignDecision;
  const agent = agents.find((candidate) => candidate.id === valid.agentId) as Agent;
  const officeId = agent.officeId as string;
  if (task.ceoDecision?.agentId === agent.id && task.agentId === agent.id) return ok(task);
  const ceo = agents.find(isCeoAgent);
  if (!ceo || task.agentId !== ceo.id) {
    return conflict("task_not_with_ceo", "Cette tâche n'est pas confiée au CEO.");
  }
  if (task.status !== "todo") {
    return conflict("task_not_editable", "La tâche n'est plus en attente de la décision du CEO.");
  }
  return ok({
    ...task,
    officeId,
    agentId: agent.id,
    status: "todo",
    failure: null,
    attempt: null,
    ceoDecision: {
      agentId: agent.id,
      reason: valid.reason,
      reformulatedPrompt: valid.reformulatedPrompt ?? null,
      source,
      decidedAt: now,
    },
    updatedAt: now,
  });
}

/**
 * Trace la carte de tâche du CEO acceptée par l'utilisateur (#254) : la tâche compte parmi celles
 * confiées via le CEO, à l'instant de sa création. Si l'utilisateur a changé d'agent sur la carte,
 * c'est son choix (`source: "user"`). Sans agent, ou confiée au CEO lui-même, la tâche n'est pas
 * confiée : elle reste sans décision.
 */
export function traceAcceptedProposal(
  task: Task,
  assignee: Pick<Agent, "id" | "kind"> | null,
  proposal: { readonly agentId: Id; readonly reason: string },
): Task {
  if (!assignee || isCeoAgent(assignee)) return task;
  const kept = assignee.id === proposal.agentId;
  return {
    ...task,
    ceoDecision: {
      agentId: assignee.id,
      reason: kept ? proposal.reason : USER_CHOICE_REASON,
      reformulatedPrompt: null,
      source: kept ? "ceo" : "user",
      decidedAt: task.createdAt,
    },
  };
}
