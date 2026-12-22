import {
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  MAX_CEO_REASON_LENGTH,
  type CeoTaskProposal,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../../text/neutralize";
import type { CeoChatContext } from "./ceo-chat-request";

export type CeoProposalValidation =
  | { ok: true; proposal: CeoTaskProposal }
  /** `message` : texte du bridge (rendu au modèle), qui ne reprend jamais la valeur fournie. */
  | { ok: false; message: string };

const refuse = (message: string): CeoProposalValidation => ({ ok: false, message });

/** Texte rogné puis neutralisé ; `null` si absent, non textuel ou hors bornes (jamais tronqué). */
export function boundedText(
  value: unknown,
  max: number,
  options: { keepNewlines: boolean; required: boolean },
): string | null {
  if (typeof value !== "string") return null;
  const text = neutralizeControlCharacters(value.trim(), { keepNewlines: options.keepNewlines });
  if (text.length > max || (options.required && text === "")) return null;
  return text;
}

/**
 * Valide la proposition de tâche (non fiable) rendue par le modèle : bornes sans troncature, textes
 * rognés et neutralisés, description vide retirée, `agentId` ∈ équipe du contexte, `officeId` = bureau
 * de cet agent et présent dans les bureaux du contexte. Les champs superflus sont retirés.
 */
export function validateCeoProposal(raw: unknown, context: CeoChatContext): CeoProposalValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse("la proposition n'est pas un objet");
  }
  const fields = raw as Record<string, unknown>;
  const title = boundedText(fields.title, MAX_CEO_PROPOSAL_TITLE_LENGTH, {
    keepNewlines: false,
    required: true,
  });
  if (title === null) return refuse("titre absent ou hors bornes");
  const reason = boundedText(fields.reason, MAX_CEO_REASON_LENGTH, {
    keepNewlines: true,
    required: true,
  });
  if (reason === null) return refuse("raison absente ou hors bornes");
  let description: string | null = "";
  if (fields.description !== undefined) {
    description = boundedText(fields.description, MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH, {
      keepNewlines: true,
      required: false,
    });
    if (description === null) return refuse("description invalide ou hors bornes");
  }
  const member = context.team.find((candidate) => candidate.agentId === fields.agentId);
  if (!member) return refuse("l'agent choisi ne fait pas partie de l'équipe");
  if (fields.officeId !== member.officeId) {
    return refuse("le bureau doit être celui de l'agent choisi");
  }
  if (!context.offices.some((office) => office.officeId === member.officeId)) {
    return refuse("le bureau de l'agent n'existe pas");
  }
  return {
    ok: true,
    proposal: {
      title,
      ...(description === "" ? {} : { description }),
      officeId: member.officeId,
      agentId: member.agentId,
      reason,
    },
  };
}
