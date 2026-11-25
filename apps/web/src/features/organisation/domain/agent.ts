import {
  MODEL_ID_PATTERN,
  TOOL_NAME_PATTERN,
  type Agent as SharedAgent,
  type Id,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import { MAX_NAME_LENGTH, type Creation, type Timestamps } from "./entity";
import { invalid, type OrganisationError } from "./errors";
import { err, ok, type Result } from "./result";

const MAX_PROMPT_LENGTH = 20_000;
const MAX_TOOLS = 64;
const MAX_MODEL_LENGTH = 100;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const POLICIES: readonly ToolApprovalPolicy[] = ["ask_always", "auto_read_only"];

export type Agent = Readonly<Omit<SharedAgent, "allowedTools">> & {
  readonly allowedTools: readonly string[];
} & Timestamps;

/** Configuration d'un agent (tout sauf l'identité et le bureau). */
export interface AgentDraft {
  readonly name: string;
  readonly role: string;
  readonly systemPrompt: string;
  readonly allowedTools: readonly string[];
  readonly toolApproval: ToolApprovalPolicy;
  readonly model: string;
  readonly appearance: { readonly color: string };
}

const REQUIRED_FIELDS = [
  "name",
  "role",
  "systemPrompt",
  "allowedTools",
  "toolApproval",
  "model",
  "appearance",
] as const satisfies readonly (keyof AgentDraft)[];

type Config = Pick<Agent, keyof AgentDraft>;

function trimmedLabel(field: "name" | "role", raw: string): Result<string, OrganisationError> {
  const value = raw.trim();
  if (value.length < 1 || value.length > MAX_NAME_LENGTH) {
    return invalid(field, `Ce champ doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`);
  }
  return ok(value);
}

function validateTools(tools: readonly string[]): Result<readonly string[], OrganisationError> {
  if (tools.length > MAX_TOOLS) return invalid("allowedTools", `Au plus ${MAX_TOOLS} outils.`);
  if (!tools.every((tool) => TOOL_NAME_PATTERN.test(tool))) {
    return invalid(
      "allowedTools",
      "Nom d'outil invalide (nom simple attendu, sans règle ni motif).",
    );
  }
  return ok([...new Set(tools)]);
}

function validateModel(raw: string): Result<string, OrganisationError> {
  const model = raw.trim();
  if (model.length > MAX_MODEL_LENGTH || (model !== "" && !MODEL_ID_PATTERN.test(model))) {
    return invalid("model", "Identifiant de modèle invalide.");
  }
  return ok(model);
}

function validateConfig(draft: Partial<AgentDraft>): Result<Partial<Config>, OrganisationError> {
  const config: { -readonly [K in keyof Config]?: Config[K] } = {};
  if (draft.name !== undefined) {
    const name = trimmedLabel("name", draft.name);
    if (!name.ok) return name;
    config.name = name.value;
  }
  if (draft.role !== undefined) {
    const role = trimmedLabel("role", draft.role);
    if (!role.ok) return role;
    config.role = role.value;
  }
  if (draft.systemPrompt !== undefined) {
    if (draft.systemPrompt.length > MAX_PROMPT_LENGTH) {
      return invalid(
        "systemPrompt",
        `Le prompt système ne doit pas dépasser ${MAX_PROMPT_LENGTH} caractères.`,
      );
    }
    config.systemPrompt = draft.systemPrompt;
  }
  if (draft.allowedTools !== undefined) {
    const tools = validateTools(draft.allowedTools);
    if (!tools.ok) return tools;
    config.allowedTools = tools.value;
  }
  if (draft.toolApproval !== undefined) {
    if (!POLICIES.includes(draft.toolApproval)) {
      return invalid("toolApproval", "Politique d'approbation inconnue.");
    }
    config.toolApproval = draft.toolApproval;
  }
  if (draft.model !== undefined) {
    const model = validateModel(draft.model);
    if (!model.ok) return model;
    config.model = model.value;
  }
  if (draft.appearance !== undefined) {
    if (!COLOR.test(draft.appearance.color)) {
      return invalid("appearance.color", "La couleur doit être au format #rrggbb.");
    }
    config.appearance = { color: draft.appearance.color.toLowerCase() };
  }
  return ok(config);
}

/**
 * Recrute un agent. Tous les champs sont requis (`toolApproval` absent est refusé) ; la règle
 * d'effectif du bureau relève de `staffing`.
 */
export function hireAgent(
  { id, now }: Creation,
  input: AgentDraft & { readonly officeId: Id | null },
): Result<Agent, OrganisationError> {
  const { officeId, ...draft } = input;
  const missing = REQUIRED_FIELDS.find((field) => draft[field] === undefined);
  if (missing) return invalid(missing, "Ce champ est requis.");
  const config = validateConfig(draft);
  if (!config.ok) return config;
  return ok({ id, ...(config.value as Config), officeId, createdAt: now, updatedAt: now });
}

/** Modifie les champs de configuration fournis (le bureau change par `moveAgent`). */
export function updateAgent(
  agent: Agent,
  changes: Partial<AgentDraft>,
  now: number,
): Result<Agent, OrganisationError> {
  const config = validateConfig(changes);
  if (!config.ok) return err(config.error);
  return ok({ ...agent, ...config.value, updatedAt: now });
}

/** Affecte l'agent à un bureau (ou à aucun) ; effectif et tâches ouvertes : `staffing`. */
export function moveAgent(agent: Agent, officeId: Id | null, now: number): Agent {
  return { ...agent, officeId, updatedAt: now };
}
