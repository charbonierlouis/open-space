import {
  MAX_AGENT_ACTION_INPUT_BYTES,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  type AgentTaskCreation,
} from "@open-space/shared/domain";
import type { OrganisationContext } from "./organisation-context";
import { boundedText, inputBytes, rawIdentifier } from "./raw-input";

export type AgentTaskCreationValidation =
  | { ok: true; action: AgentTaskCreation }
  /** `message` : texte du bridge (rendu au modèle), qui ne reprend jamais la valeur fournie. */
  | { ok: false; message: string };

const refuse = (message: string): AgentTaskCreationValidation => ({ ok: false, message });

/**
 * Valide l'entrée brute (non fiable) de l'outil `create_task` : taille bornée, titre et description
 * rognés et neutralisés sans troncature, `agentId` ∈ équipe du contexte, `officeId` ∈ bureaux du
 * contexte et, avec un agent, égal au bureau de cet agent. Champs superflus retirés. `workflowId`
 * (#213) n'existe que si le contexte porte les workflows et exclut `agentId` et `officeId`.
 */
export function validateAgentTaskCreation(
  raw: unknown,
  context: OrganisationContext,
): AgentTaskCreationValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse("l'entrée n'est pas un objet");
  }
  const bytes = inputBytes(raw);
  if (bytes === null || bytes > MAX_AGENT_ACTION_INPUT_BYTES) {
    return refuse("entrée trop volumineuse");
  }
  const fields = raw as Record<string, unknown>;
  const title = boundedText(fields.title, MAX_TASK_TITLE_LENGTH, {
    keepNewlines: false,
    required: true,
  });
  if (title === null) {
    return refuse(`titre absent ou hors bornes (1 à ${MAX_TASK_TITLE_LENGTH} caractères)`);
  }
  let description: string | null = "";
  if (fields.description !== undefined) {
    description = boundedText(fields.description, MAX_AGENT_TASK_DESCRIPTION_LENGTH, {
      keepNewlines: true,
      required: false,
    });
    if (description === null) {
      return refuse(
        `description invalide ou hors bornes (au plus ${MAX_AGENT_TASK_DESCRIPTION_LENGTH} caractères)`,
      );
    }
  }
  let workflowId: string | undefined;
  if (fields.workflowId !== undefined) {
    if (context.workflows === undefined) {
      return refuse("workflowId n'est pas disponible (aucun workflow n'est ouvert à cette tâche)");
    }
    const id = rawIdentifier(fields.workflowId);
    if (id === null)
      return refuse("workflowId invalide (identifiant non vide, voir list_workflows)");
    if (fields.agentId !== undefined || fields.officeId !== undefined) {
      return refuse(
        "workflowId exclut agentId et officeId : l'agent et le bureau sont ceux de la première étape du workflow",
      );
    }
    workflowId = id;
  }
  let agentId: string | undefined;
  let memberOffice: string | undefined;
  if (fields.agentId !== undefined) {
    const member = context.team.find((candidate) => candidate.agentId === fields.agentId);
    if (!member) return refuse("l'agent choisi ne fait pas partie de l'équipe (voir list_team)");
    agentId = member.agentId;
    memberOffice = member.officeId;
  }
  let officeId: string | undefined;
  if (fields.officeId !== undefined) {
    const office = context.offices.find((candidate) => candidate.officeId === fields.officeId);
    if (!office) return refuse("le bureau choisi n'existe pas (voir list_team)");
    if (memberOffice !== undefined && office.officeId !== memberOffice) {
      return refuse("le bureau doit être celui de l'agent choisi");
    }
    officeId = office.officeId;
  }
  return {
    ok: true,
    action: {
      kind: "create_task",
      title,
      ...(description === "" ? {} : { description }),
      ...(agentId === undefined ? {} : { agentId }),
      ...(officeId === undefined ? {} : { officeId }),
      ...(workflowId === undefined ? {} : { workflowId }),
    },
  };
}
