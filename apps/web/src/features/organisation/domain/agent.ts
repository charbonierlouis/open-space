import {
  MAX_AGENT_TOOL_NAME_LENGTH,
  MAX_REQUESTABLE_TOOLS,
  TOOL_NAME_PATTERN,
  AGENT_CAPABILITIES,
  type AgentCapability,
  type Agent as SharedAgent,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import { ensureAgentNotCeo, ensureOfficeAcceptsHires } from "./ceo";
import { MAX_NAME_LENGTH, type Creation, type Timestamps } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { checkModelChoice } from "./model-choice";
import type { Office } from "./office";
import { err, ok, type Result } from "./result";
import { INHERIT_TOOL_ACCESS, ensureAccessWithin, type ToolAccess } from "./tool-access";
import { toolPolicyFor } from "./tool-policy";

export const MAX_PROMPT_LENGTH = 20_000;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const POLICIES: readonly ToolApprovalPolicy[] = ["ask_always", "auto_read_only"];

/** Type d'agent : embauché, ou le CEO (agent système unique par entreprise, voir `ceo.ts`). */
export type AgentKind = "hired" | "ceo";

export type Agent = Readonly<Omit<SharedAgent, "allowedTools" | "requestableTools">> & {
  readonly allowedTools: readonly string[];
  /**
   * Outils que l'agent peut demander (#69), en plus de `allowedTools` : un outil hors des deux est
   * interdit. Absente (agent créé avant #69) : ancien comportement, rien n'est interdit.
   */
  readonly requestableTools?: readonly string[];
  readonly kind: AgentKind;
  /** Outils de l'agent (#116) : tous ceux de son bureau (`inherit`) ou une sélection incluse. */
  readonly toolAccess: ToolAccess;
} & Timestamps;

/** Configuration d'un agent (tout sauf l'identité et le bureau). */
export interface AgentDraft {
  readonly name: string;
  readonly role: string;
  readonly systemPrompt: string;
  readonly allowedTools: readonly string[];
  /** Outils à demander (#69) ; absente : ancien comportement (voir `Agent.requestableTools`). */
  readonly requestableTools?: readonly string[];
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

function validateTools(
  field: "allowedTools" | "requestableTools",
  tools: readonly string[],
): Result<readonly string[], OrganisationError> {
  if (tools.length > MAX_REQUESTABLE_TOOLS)
    return invalid(field, `Au plus ${MAX_REQUESTABLE_TOOLS} outils.`);
  // Les noms à demander sont aussi bornés comme le bridge les vérifie (`task.assign`).
  const tooLong = (tool: string) =>
    field === "requestableTools" && tool.length > MAX_AGENT_TOOL_NAME_LENGTH;
  if (!tools.every((tool) => TOOL_NAME_PATTERN.test(tool) && !tooLong(tool))) {
    return invalid(field, "Nom d'outil invalide (nom simple attendu, sans règle ni motif).");
  }
  return ok([...new Set(tools)]);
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
    const tools = validateTools("allowedTools", draft.allowedTools);
    if (!tools.ok) return tools;
    config.allowedTools = tools.value;
  }
  if (draft.requestableTools !== undefined) {
    const tools = validateTools("requestableTools", draft.requestableTools);
    if (!tools.ok) return tools;
    config.requestableTools = tools.value;
  }
  if (draft.toolApproval !== undefined) {
    if (!POLICIES.includes(draft.toolApproval)) {
      return invalid("toolApproval", "Politique d'approbation inconnue.");
    }
    config.toolApproval = draft.toolApproval;
  }
  if (draft.model !== undefined) {
    const model = checkModelChoice(draft.model);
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
 * Champs d'un agent que la fiche « Mon équipe » modifie : prénom, métier, façon de travailler,
 * consignes et couleur. Les outils (`allowedTools`) et le modèle n'en font pas partie : ils restent
 * ceux du catalogue (le type l'interdit).
 */
export type AgentChanges = Partial<
  Pick<AgentDraft, "name" | "role" | "systemPrompt" | "toolApproval" | "appearance">
>;

/** Champs d'un formulaire d'agent ; `changes` : erreur qui ne porte sur aucun champ (modification vide). */
export type AgentField = "name" | "role" | "systemPrompt" | "toolApproval" | "color" | "changes";
/** Message d'erreur par champ invalide (les champs valides sont absents). */
export type AgentChangeErrors = Partial<Record<AgentField, string>>;

/** Saisie d'une fiche d'agent : ce que les champs affichent (la couleur en `#rrggbb`, quelle que soit la casse). */
export interface AgentEdit {
  readonly name: string;
  readonly role: string;
  readonly color: string;
  readonly toolApproval: ToolApprovalPolicy;
  readonly systemPrompt: string;
}

/**
 * Ce qu'une saisie change vraiment par rapport à l'agent : un espace autour du prénom ou du métier, ou une
 * couleur en majuscules, n'est pas une modification (la normalisation est celle de `checkAgentChanges`).
 * Un prénom vidé en est une : `checkAgentChanges` la refusera.
 */
export function agentChangesFrom(agent: Agent, edit: AgentEdit): AgentChanges {
  const changes: { -readonly [K in keyof AgentChanges]: AgentChanges[K] } = {};
  if (edit.name.trim() !== agent.name) changes.name = edit.name;
  if (edit.role.trim() !== agent.role) changes.role = edit.role;
  if (edit.color.toLowerCase() !== agent.appearance.color.toLowerCase()) {
    changes.appearance = { color: edit.color };
  }
  if (edit.toolApproval !== agent.toolApproval) changes.toolApproval = edit.toolApproval;
  if (edit.systemPrompt !== agent.systemPrompt) changes.systemPrompt = edit.systemPrompt;
  return changes;
}

/**
 * Vérifie les modifications d'une fiche avec les règles de l'API (prénom et métier rognés de 1 à 80
 * caractères, consignes ≤ 20 000, politique connue, couleur `#rrggbb` en minuscules) et signale
 * **toutes** les erreurs par champ. Valide, renvoie la forme normalisée, limitée aux champs fournis.
 * Une modification vide est refusée, sauf si l'agent change aussi de bureau (`moving`).
 */
export function checkAgentChanges(
  changes: AgentChanges,
  { moving = false }: { readonly moving?: boolean } = {},
): Result<AgentChanges, AgentChangeErrors> {
  const errors: { -readonly [K in AgentField]?: string } = {};
  const value: { -readonly [K in keyof AgentChanges]: AgentChanges[K] } = {};
  if (changes.name !== undefined) {
    const name = trimmedLabel("name", changes.name);
    if (name.ok) value.name = name.value;
    else errors.name = name.error.message;
  }
  if (changes.role !== undefined) {
    const role = trimmedLabel("role", changes.role);
    if (role.ok) value.role = role.value;
    else errors.role = role.error.message;
  }
  if (changes.systemPrompt !== undefined) {
    if (changes.systemPrompt.length > MAX_PROMPT_LENGTH) {
      errors.systemPrompt = `Les consignes ne doivent pas dépasser ${MAX_PROMPT_LENGTH} caractères.`;
    } else {
      value.systemPrompt = changes.systemPrompt;
    }
  }
  if (changes.toolApproval !== undefined) {
    if (POLICIES.includes(changes.toolApproval)) value.toolApproval = changes.toolApproval;
    else errors.toolApproval = "Choisissez une façon de travailler.";
  }
  if (changes.appearance !== undefined) {
    if (COLOR.test(changes.appearance.color)) {
      value.appearance = { color: changes.appearance.color.toLowerCase() };
    } else {
      errors.color = "La couleur doit être au format #rrggbb.";
    }
  }
  if (Object.keys(errors).length > 0) return err(errors);
  if (Object.keys(value).length === 0 && !moving) {
    return err({ changes: "Aucune modification à enregistrer." });
  }
  return ok(value);
}

/**
 * Recrute un agent dans `office` (ou dans aucun). Tous les champs sont requis (`toolApproval`
 * absent est refusé) ; le bureau du CEO n'accepte aucune embauche ; la règle d'effectif du bureau
 * relève de `staffing`.
 */
export function hireAgent(
  { id, now }: Creation,
  draft: AgentDraft,
  office: Pick<Office, "id" | "kind"> | null,
): Result<Agent, OrganisationError> {
  if (office) {
    const open = ensureOfficeAcceptsHires(office);
    if (!open.ok) return open;
  }
  const missing = REQUIRED_FIELDS.find((field) => draft[field] === undefined);
  if (missing) return invalid(missing, "Ce champ est requis.");
  const config = validateConfig(draft);
  if (!config.ok) return config;
  return ok({
    id,
    kind: "hired",
    ...(config.value as Config),
    officeId: office?.id ?? null,
    toolAccess: INHERIT_TOOL_ACCESS,
    createdAt: now,
    updatedAt: now,
  });
}

/** Modifie les champs de configuration fournis (le bureau change par `moveAgent`). */
export function updateAgent(
  agent: Agent,
  changes: Partial<AgentDraft>,
  now: number,
): Result<Agent, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  const config = validateConfig(changes);
  if (!config.ok) return err(config.error);
  return ok({ ...agent, ...config.value, updatedAt: now });
}

/**
 * Affecte l'agent à un bureau (ou à aucun) ; effectif et tâches ouvertes : `staffing`. Le CEO ne
 * bouge pas et personne n'entre dans le bureau du CEO.
 */
export function moveAgent(
  agent: Agent,
  office: Pick<Office, "id" | "kind"> | null,
  now: number,
): Result<Agent, OrganisationError> {
  const movable = ensureAgentNotCeo(agent);
  if (!movable.ok) return movable;
  if (office) {
    const open = ensureOfficeAcceptsHires(office);
    if (!open.ok) return open;
  }
  return ok({ ...agent, officeId: office?.id ?? null, updatedAt: now });
}

/**
 * Définit l'accès aux outils de l'agent (#116). Le CEO n'a aucun outil (409, avant tout) ; la
 * sélection doit être incluse dans celle de son bureau (`parentToolIds` : les outils du bureau, ou
 * ceux de l'entreprise s'il n'en a pas), sinon refus explicite (422).
 */
export function setAgentToolAccess(
  agent: Agent,
  toolAccess: ToolAccess,
  parentToolIds: readonly string[],
  now: number,
): Result<Agent, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  const within = ensureAccessWithin(toolAccess, parentToolIds);
  if (!within.ok) return within;
  return ok({ ...agent, toolAccess: within.value, updatedAt: now });
}

/**
 * Agent embauché avant les permissions (#69) : sans liste d'outils à demander, rien ne lui est
 * interdit. Le CEO (agent système) n'est jamais « non restreint » : il n'a pas de fiche de permissions.
 */
export const isUnrestrictedAgent = (agent: Pick<Agent, "kind" | "requestableTools">): boolean =>
  agent.kind !== "ceo" && agent.requestableTools === undefined;

const isCapability = (value: string): value is AgentCapability =>
  (AGENT_CAPABILITIES as readonly string[]).includes(value);

/**
 * Restreint un agent d'avant #69 (#185), le seul sans liste d'outils à demander : la liste et
 * `allowedTools` viennent des capacités choisies, par `toolPolicyFor`, exactement comme à
 * l'embauche. Un agent déjà restreint est refusé (409), le CEO aussi ; les capacités doivent être
 * connues et sans doublon. Une liste vide est permise : rien ne peut être demandé.
 */
export function restrictAgent(
  agent: Agent,
  capabilities: readonly string[],
  now: number,
): Result<Agent, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  if (agent.requestableTools !== undefined) {
    return conflict("agent_already_restricted", "Cet agent est déjà restreint.");
  }
  const known = capabilities.filter(isCapability);
  if (known.length !== capabilities.length || new Set(known).size !== known.length) {
    return invalid(
      "capabilities",
      "Capacités inconnues ou en double (lecture, modification, web, commandes).",
    );
  }
  return ok({ ...agent, ...toolPolicyFor(known), updatedAt: now });
}
