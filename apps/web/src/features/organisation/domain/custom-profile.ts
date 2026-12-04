import {
  READ_ONLY_TOOLS,
  type ModelAlias,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import { AGENT_COLORS } from "./agent-palette";
import { MAX_NAME_LENGTH, type Creation } from "./entity";
import { invalid, type OrganisationError } from "./errors";
import { MODEL_CHOICES, modelChoiceToModel, type ModelChoice } from "./model-choice";
import { RECRUITMENT_CATALOGUE, type RecruitmentProfile } from "./recruitment-catalogue";
import { ok, type Result } from "./result";

/** Ce qu'un agent peut faire, en familles d'actions (l'interface les nomme en mots simples). */
export const CAPABILITY_IDS = ["read", "edit", "web", "commands"] as const;
export type CapabilityId = (typeof CAPABILITY_IDS)[number];

/**
 * Ancienne « rapidité » des profils (avant #125), conservée pour relire les anciennes données :
 * chacune devient l'alias de modèle équivalent (`fast` → `haiku`, `balanced` → `sonnet`,
 * `capable` → `opus`). Aucun identifiant daté n'est figé ici, il vieillirait.
 */
export const SPEEDS = ["fast", "balanced", "capable"] as const;
export type Speed = (typeof SPEEDS)[number];

export const SPEED_MODELS: Readonly<Record<Speed, ModelAlias>> = {
  fast: "haiku",
  balanced: "sonnet",
  capable: "opus",
};

/** Choix de modèle équivalent à une ancienne rapidité (migration douce). */
export function modelChoiceFromSpeed(speed: Speed): ModelChoice {
  return SPEED_MODELS[speed];
}

export const MAX_INSTRUCTIONS_LENGTH = 4000;

/** Profil créé par l'utilisateur : une entrée de plus du catalogue, rattachée à l'entreprise. */
export interface CustomProfileDraft {
  readonly name: string;
  /** Métier en mots simples. */
  readonly jobTitle: string;
  /** « Comment il travaille » : devient les consignes (prompt système) de l'agent. */
  readonly instructions: string;
  readonly capabilities: readonly CapabilityId[];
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
  const capabilities = CAPABILITY_IDS.filter((capability) =>
    draft.capabilities.includes(capability),
  );
  if (
    capabilities.length === 0 ||
    !draft.capabilities.every((capability) => CAPABILITY_IDS.includes(capability))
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

const TOOLS_BY_CAPABILITY: Readonly<Record<Exclude<CapabilityId, "read">, readonly string[]>> = {
  edit: ["Edit", "Write"],
  web: ["WebFetch", "WebSearch"],
  commands: ["Bash"],
};

export interface ToolPolicy {
  readonly allowedTools: readonly string[];
  readonly expectedApprovalTools: readonly string[];
  readonly toolApproval: ToolApprovalPolicy;
}

/**
 * Règle de sécurité des profils : seule la lecture (`READ_ONLY_TOOLS`) est auto-approuvée.
 * `allowedTools` signifie « exécuté sans demande » : modifier, web et commandes n'y figurent jamais
 * et passent par la demande d'autorisation (`ask_always`). `auto_read_only` n'est choisi que si
 * l'agent ne fait que lire.
 */
export function toolPolicyFor(capabilities: readonly CapabilityId[]): ToolPolicy {
  const reads = capabilities.includes("read");
  const others = (["edit", "web", "commands"] as const)
    .filter((capability) => capabilities.includes(capability))
    .flatMap((capability) => TOOLS_BY_CAPABILITY[capability]);
  return {
    allowedTools: reads ? [...READ_ONLY_TOOLS] : [],
    expectedApprovalTools: others,
    toolApproval: reads && others.length === 0 ? "auto_read_only" : "ask_always",
  };
}

const DESCRIPTION_LENGTH = 140;

/** Un profil personnel devient un profil de catalogue : mêmes cartes, même embauche. */
export function customProfileToRecruitment(profile: CustomProfile): RecruitmentProfile {
  const { allowedTools, expectedApprovalTools, toolApproval } = toolPolicyFor(profile.capabilities);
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
    expectedApprovalTools,
    recommendedModel: profile.model,
    draft: {
      name: profile.name,
      role: profile.jobTitle,
      systemPrompt: profile.instructions,
      allowedTools,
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
