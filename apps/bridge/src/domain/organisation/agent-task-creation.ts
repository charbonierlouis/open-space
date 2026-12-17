import {
  MAX_AGENT_ACTION_INPUT_BYTES,
  MAX_AGENT_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  type AgentTaskCreation,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../text/neutralize";
import type { OrganisationContext } from "./organisation-context";

export type AgentTaskCreationValidation =
  | { ok: true; action: AgentTaskCreation }
  /** `message` : texte du bridge (rendu au modèle), qui ne reprend jamais la valeur fournie. */
  | { ok: false; message: string };

const refuse = (message: string): AgentTaskCreationValidation => ({ ok: false, message });

/** Texte rogné puis neutralisé ; `null` si non textuel ou hors bornes (jamais tronqué). */
function boundedText(
  value: unknown,
  max: number,
  options: { keepNewlines: boolean; required: boolean },
): string | null {
  if (typeof value !== "string") return null;
  const text = neutralizeControlCharacters(value.trim(), { keepNewlines: options.keepNewlines });
  if (text.length > max || (options.required && text === "")) return null;
  return text;
}

/** Taille de l'entrée en octets (JSON) ; `null` si elle n'est pas sérialisable. */
function inputBytes(raw: unknown): number | null {
  try {
    return new TextEncoder().encode(JSON.stringify(raw)).length;
  } catch {
    return null;
  }
}

/**
 * Valide l'entrée brute (non fiable) de l'outil `create_task` : taille bornée, titre et description
 * rognés et neutralisés sans troncature, `agentId` ∈ équipe du contexte, `officeId` ∈ bureaux du
 * contexte et, avec un agent, égal au bureau de cet agent. Champs superflus retirés.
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
    },
  };
}
