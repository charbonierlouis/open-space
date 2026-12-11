import { AGENT_CAPABILITIES, type AgentCapability, type Id } from "@open-space/shared/domain";
import { AGENT_COLORS } from "./agent-palette";
import { MAX_NAME_LENGTH, type Creation } from "./entity";
import { invalid, type OrganisationError } from "./errors";
import { MODEL_CHOICES, modelChoiceToModel, type ModelChoice } from "./model-choice";
import { RECRUITMENT_CATALOGUE, type RecruitmentProfile } from "./recruitment-catalogue";
import { ok, type Result } from "./result";
import { toolPolicyFor } from "./tool-policy";

export const MAX_INSTRUCTIONS_LENGTH = 4000;

/** Profil créé par l'utilisateur : une entrée de plus du catalogue, rattachée à l'entreprise. */
export interface CustomProfileDraft {
  readonly name: string;
  /** Métier en mots simples. */
  readonly jobTitle: string;
  /** « Comment il travaille » : devient les consignes (prompt système) de l'agent. */
  readonly instructions: string;
  readonly capabilities: readonly AgentCapability[];
  /** Modèle choisi : conseillé à l'embauche (le recruteur peut en prendre un autre). */
  readonly model: ModelChoice;
  /** Couleur de la palette `AGENT_COLORS`. */
  readonly color: string;
}

export interface CustomProfile extends CustomProfileDraft {
  readonly id: Id;
  readonly createdAt: number;
}

function label(field: "name" | "jobTitle", raw: string): Result<string, OrganisationError> {
  const value = raw.trim();
  if (value.length < 1 || value.length > MAX_NAME_LENGTH) {
    return invalid(field, `Ce champ doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`);
  }
  return ok(value);
}

export function createCustomProfile(
  { id, now }: Creation,
  draft: CustomProfileDraft,
): Result<CustomProfile, OrganisationError> {
  const name = label("name", draft.name);
  if (!name.ok) return name;
  const jobTitle = label("jobTitle", draft.jobTitle);
  if (!jobTitle.ok) return jobTitle;
  const instructions = draft.instructions.trim();
  if (instructions.length < 1 || instructions.length > MAX_INSTRUCTIONS_LENGTH) {
    return invalid(
      "instructions",
      `Les consignes doivent contenir de 1 à ${MAX_INSTRUCTIONS_LENGTH} caractères.`,
    );
  }
  const capabilities = AGENT_CAPABILITIES.filter((capability) =>
    draft.capabilities.includes(capability),
  );
  if (
    capabilities.length === 0 ||
    !draft.capabilities.every((capability) => AGENT_CAPABILITIES.includes(capability))
  ) {
    return invalid("capabilities", "Choisissez au moins une chose que l'agent peut faire.");
  }
  if (!MODEL_CHOICES.includes(draft.model)) return invalid("model", "Modèle inconnu.");
  if (!AGENT_COLORS.includes(draft.color)) {
    return invalid("color", "Choisissez une couleur de la palette.");
  }
  return ok({
    id,
    name: name.value,
    jobTitle: jobTitle.value,
    instructions,
    capabilities,
    model: draft.model,
    color: draft.color,
    createdAt: now,
  });
}

const DESCRIPTION_LENGTH = 140;

/** Un profil personnel devient un profil de catalogue : mêmes cartes, même embauche. */
export function customProfileToRecruitment(profile: CustomProfile): RecruitmentProfile {
  const { allowedTools, requestableTools, toolApproval } = toolPolicyFor(profile.capabilities);
  // Par caractère (pas par unité UTF-16) : un emoji n'est jamais coupé en deux.
  const characters = Array.from(profile.instructions);
  const description =
    characters.length > DESCRIPTION_LENGTH
      ? `${characters.slice(0, DESCRIPTION_LENGTH).join("").trimEnd()}…`
      : profile.instructions;
  return {
    id: profile.id,
    category: "custom",
    createdByUser: true,
    jobTitle: profile.jobTitle,
    pronoun: "neutre",
    description,
    capabilities: profile.capabilities,
    recommendedModel: profile.model,
    draft: {
      name: profile.name,
      role: profile.jobTitle,
      systemPrompt: profile.instructions,
      allowedTools,
      requestableTools,
      toolApproval,
      model: modelChoiceToModel(profile.model),
      appearance: { color: profile.color },
    },
  };
}

/** Catalogue fusionné : le catalogue intégré, puis les profils de l'entreprise (ordre de création). */
export function mergeCatalogue(custom: readonly CustomProfile[]): RecruitmentProfile[] {
  return [...RECRUITMENT_CATALOGUE, ...custom.map(customProfileToRecruitment)];
}
