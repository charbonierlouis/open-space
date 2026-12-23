import {
  MAX_SKILL_LEVELS,
  alwaysAllowTargetOf,
  isSkillLevel,
  isSkillName,
  skillLevelOf,
  type AgentCapability,
  type Agent as SharedAgent,
  type SkillLevel,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import { ensureAgentNotCeo, ensureOfficeAcceptsHires } from "./ceo";
import { MAX_NAME_LENGTH, type Creation, type Timestamps } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { checkModelChoice } from "./model-choice";
import type { Office } from "./office";
import { err, ok, type Result } from "./result";
import {
  INHERIT_TOOL_ACCESS,
  ensureAccessWithin,
  narrowToolAccess,
  type ToolAccess,
} from "./tool-access";
import {
  allowedLevelsFor,
  capabilityLevelsOf,
  checkCapabilities,
  checkCapabilityLevels,
  toolPolicyFor,
  toolPolicyForLevels,
} from "./tool-policy";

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
  /**
   * Profil dont l'agent vient (#299) : identifiant du catalogue intégré ou d'un profil personnalisé.
   * `null` : fiche libre, agent de départ, CEO, ou agent d'avant #299 sans profil reconnu.
   * Unique par entreprise (un profil ne s'embauche qu'une fois).
   */
  readonly profileId: string | null;
  /** Outils de l'agent (#116) : tous ceux de son bureau (`inherit`) ou une sélection incluse. */
  readonly toolAccess: ToolAccess;
} & Timestamps;

/**
 * Embauche d'un agent (#187) : ses permissions ne se donnent que par des **capacités**, la politique
 * d'outils (`allowedTools`, `requestableTools`, `toolApproval`) en est calculée par `toolPolicyFor`.
 * Aucune liste d'outils brute n'entre par ici : un agent embauché est donc toujours restreint.
 */
export interface AgentHire {
  readonly name: string;
  readonly role: string;
  readonly systemPrompt: string;
  readonly capabilities: readonly string[];
  readonly model: string;
  readonly appearance: { readonly color: string };
  /** Profil d'origine (#299), posé par le serveur quand il construit la fiche d'un profil. */
  readonly profileId?: string | null;
}

/**
 * Modifications d'un agent par l'API (`updateAgent`) : jamais d'outils (ils ne changent que par
 * `restrictAgent`) ; `toolApproval` seulement pour un agent non restreint (voir `updateAgent`).
 */
export type AgentUpdate = Partial<
  Pick<AgentDraft, "name" | "role" | "systemPrompt" | "toolApproval" | "model" | "appearance">
>;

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
  "capabilities",
  "model",
  "appearance",
] as const satisfies readonly (keyof AgentHire)[];

type Config = Pick<
  Agent,
  "name" | "role" | "systemPrompt" | "toolApproval" | "model" | "appearance"
>;

function trimmedLabel(field: "name" | "role", raw: string): Result<string, OrganisationError> {
  const value = raw.trim();
  if (value.length < 1 || value.length > MAX_NAME_LENGTH) {
    return invalid(field, `Ce champ doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`);
  }
  return ok(value);
}

function validateConfig(draft: AgentUpdate): Result<Partial<Config>, OrganisationError> {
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
 * Recrute un agent dans `office` (ou dans aucun). Tous les champs sont requis, dont les capacités
 * (au moins une, connues, sans doublon : `checkCapabilities`) d'où vient la politique d'outils ;
 * le bureau du CEO n'accepte aucune embauche ; la règle d'effectif du bureau relève de `staffing`.
 */
export function hireAgent(
  { id, now }: Creation,
  hire: AgentHire,
  office: Pick<Office, "id" | "kind"> | null,
): Result<Agent, OrganisationError> {
  if (office) {
    const open = ensureOfficeAcceptsHires(office);
    if (!open.ok) return open;
  }
  const missing = REQUIRED_FIELDS.find((field) => hire[field] === undefined);
  if (missing) return invalid(missing, "Ce champ est requis.");
  const config = validateConfig(hire);
  if (!config.ok) return config;
  const capabilities = checkCapabilities(hire.capabilities);
  if (!capabilities.ok) return capabilities;
  return ok({
    id,
    kind: "hired",
    profileId: hire.profileId ?? null,
    ...(config.value as Config),
    ...toolPolicyFor(capabilities.value),
    officeId: office?.id ?? null,
    toolAccess: INHERIT_TOOL_ACCESS,
    createdAt: now,
    updatedAt: now,
  });
}

/** Ce qu'on choisit en dupliquant un agent (#444) ; tout le reste vient de la source. */
export interface AgentDuplication {
  readonly name: string;
  readonly color: string;
  /** Absent : le modèle de la source. */
  readonly model?: string;
  /** Absent : l'accès de la source, réduit à ce que le bureau offre. */
  readonly toolAccess?: ToolAccess;
}

/**
 * Copie d'un agent dans `office` (#444) : rôle, consignes brutes (`{{nom}}` compris), droits, niveaux
 * par skill et façon de travailler, sans référence partagée. La copie est une fiche libre
 * (`profileId` nul : la règle « un profil = un agent » ne la concerne pas). `officeToolIds` : les
 * outils que le bureau offre ; la copie n'en reçoit jamais d'autre. Refusés : le CEO, un agent sans
 * profil de boutique, un agent non restreint et le bureau du CEO. L'effectif relève de `staffing`,
 * l'unicité du nom de `ensureNameAvailable`.
 */
export function duplicateAgent(
  { id, now }: Creation,
  source: Agent,
  choices: AgentDuplication,
  office: Pick<Office, "id" | "kind">,
  officeToolIds: readonly string[],
): Result<Agent, OrganisationError> {
  const copyable = ensureAgentNotCeo(source);
  if (!copyable.ok) return copyable;
  if (source.profileId === null) {
    return conflict(
      "agent_not_duplicable",
      "Seul un agent embauché depuis la boutique peut être dupliqué.",
    );
  }
  if (isUnrestrictedAgent(source)) {
    return conflict("agent_not_restricted", `Restreignez d'abord ${source.name} dans sa fiche.`);
  }
  const open = ensureOfficeAcceptsHires(office);
  if (!open.ok) return open;
  const config = validateConfig({
    name: choices.name,
    appearance: { color: choices.color },
    ...(choices.model === undefined ? {} : { model: choices.model }),
  });
  if (!config.ok) return config;
  const access =
    choices.toolAccess === undefined
      ? ok(narrowToolAccess(source.toolAccess, officeToolIds))
      : ensureAccessWithin(choices.toolAccess, officeToolIds);
  if (!access.ok) return access;
  return ok({
    ...structuredClone(source),
    ...(config.value as Partial<Config>),
    id,
    kind: "hired",
    profileId: null,
    officeId: office.id,
    toolAccess: structuredClone(access.value),
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Modifie les champs de configuration fournis (le bureau change par `moveAgent`). Les outils ne
 * changent jamais ici. La politique `toolApproval` d'un agent restreint découle de ses capacités :
 * la changer est refusé (422), la valeur actuelle est un no-op ; seul un agent non restreint
 * (d'avant #69, sans capacités) la choisit.
 */
export function updateAgent(
  agent: Agent,
  changes: AgentUpdate,
  now: number,
): Result<Agent, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  const config = validateConfig(changes);
  if (!config.ok) return err(config.error);
  const { toolApproval } = config.value;
  if (
    toolApproval !== undefined &&
    toolApproval !== agent.toolApproval &&
    !isUnrestrictedAgent(agent)
  ) {
    return invalid(
      "toolApproval",
      "La façon de travailler d'un agent restreint découle de ses capacités.",
    );
  }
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

/**
 * Restreint un agent d'avant #69 (#185), le seul sans liste d'outils à demander : la liste et
 * `allowedTools` viennent des capacités choisies, par `toolPolicyFor`, exactement comme à
 * l'embauche. Un agent déjà restreint est refusé (409), le CEO aussi ; les capacités doivent être
 * connues, sans doublon, et au moins une (`checkCapabilities`, comme à l'embauche). La restriction
 * s'applique tout de suite.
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
  const checked = checkCapabilities(capabilities);
  if (!checked.ok) return checked;
  return ok({ ...agent, ...toolPolicyFor(checked.value), updatedAt: now });
}

/**
 * Règle les droits d'un agent restreint, un niveau par capacité (`never` | `ask` | `auto`) : la
 * politique d'outils en est dérivée (`toolPolicyForLevels`). Le CEO est refusé (409 `ceo_locked`),
 * un agent non restreint aussi (409 `agent_not_restricted`) : il passe par `restrictAgent`. Les
 * niveaux sont validés par `checkCapabilityLevels`. Effet à la prochaine tâche lancée.
 */
export function setAgentPermissions(
  agent: Agent,
  levels: Readonly<Record<string, unknown>>,
  now: number,
): Result<Agent, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  if (isUnrestrictedAgent(agent)) {
    return conflict(
      "agent_not_restricted",
      "Cet agent n'est pas restreint : utilisez « Restreindre » d'abord.",
    );
  }
  const checked = checkCapabilityLevels(levels);
  if (!checked.ok) return checked;
  return ok({ ...agent, ...toolPolicyForLevels(checked.value), updatedAt: now });
}

/**
 * Règle les niveaux par skill d'un agent (#209) : `never` | `ask` | `auto` pour chaque skill citée ;
 * une skill absente est demandée. Remplace les niveaux précédents ; `{}` les efface. Le CEO est
 * refusé (409 `ceo_locked`). Comme les connecteurs, aucun agent « restreint » n'est exigé. Les noms
 * sont validés par leur forme (`isSkillName`) : les skills dépendent du dossier de la tâche, le
 * domaine ne les connaît pas.
 */
export function setAgentSkillLevels(
  agent: Agent,
  levels: Readonly<Record<string, unknown>>,
  now: number,
): Result<Agent, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  const entries = Object.entries(levels);
  if (entries.length > MAX_SKILL_LEVELS) {
    return invalid("skillLevels", `Au plus ${MAX_SKILL_LEVELS} skills peuvent être réglées.`);
  }
  const checked: Record<string, SkillLevel> = {};
  for (const [name, level] of entries) {
    if (!isSkillName(name)) return invalid("skillLevels", "Nom de skill invalide.");
    if (!isSkillLevel(level)) {
      return invalid(`skillLevels.${name}`, "Choisissez un niveau parmi : never, ask, auto.");
    }
    checked[name] = level;
  }
  const updated: Agent = { ...agent, updatedAt: now };
  if (entries.length > 0) return ok({ ...updated, skillLevels: checked });
  return ok(
    Object.fromEntries(Object.entries(updated).filter(([key]) => key !== "skillLevels")) as Agent,
  );
}

/**
 * Droit passé en « Automatique » par `alwaysAllow` : une capacité, une skill, ou un connecteur Claude
 * Code (`server`, nom normalisé par Claude Code) ouvert POUR LA TÂCHE seulement (#290) : le site
 * n'enregistre rien sur la fiche de l'agent.
 */
export type AlwaysAllowGrant =
  | { readonly kind: "capability"; readonly capability: AgentCapability; readonly level: "auto" }
  | { readonly kind: "connector"; readonly server: string; readonly level: "auto" }
  | { readonly kind: "skill"; readonly skill: string; readonly level: "auto" };

/**
 * Règle unique de « Toujours autoriser » (#207), pour le cas d'usage (`alwaysAllow`) et l'offre du
 * bouton : le droit que l'outil d'une demande de permission ferait passer en « Automatique » pour
 * cet agent, ou le refus.
 *  - Outil de capacité (`CAPABILITY_TOOLS`) : permis si la capacité est « Demander » (ou déjà
 *    automatique). Refusé (422 `invalid`, champ `tool`) pour le web (jamais automatique,
 *    `allowedLevelsFor`) et pour une capacité réglée sur « Jamais » (aucune élévation sans demande) ;
 *    409 `agent_not_restricted` pour un agent non restreint (ses capacités ne sont pas réglables).
 *  - Outil de connecteur Claude Code (`mcp__<serveur>__<outil>`, serveur non interne) : permis même à
 *    un agent non restreint ; le droit vaut pour la tâche en cours seulement (#290), il n'y a plus
 *    de niveau par connecteur. Un serveur interne d'Open Space (navigateur, organisation, livrables,
 *    verdict) n'a aucun droit réglable.
 *  - Outil `Skill` (#209) : la cible est la skill de `input`, permise même à un agent non restreint,
 *    sauf si elle est réglée sur « Jamais » ; entrée sans nom de skill valide : 422 `invalid`.
 *  - Tout autre outil : 422 `invalid`. Le CEO est refusé (409 `ceo_locked`).
 */
export function alwaysAllowTarget(
  agent: Agent,
  toolName: string,
  input: unknown,
): Result<AlwaysAllowGrant, OrganisationError> {
  const editable = ensureAgentNotCeo(agent);
  if (!editable.ok) return editable;
  const target = alwaysAllowTargetOf(toolName, input);
  if (target === undefined) {
    return invalid("tool", "Cet outil n'est rattaché à aucun droit réglable.");
  }
  if (target.kind === "connector") {
    return ok({ kind: "connector", server: target.server, level: "auto" });
  }
  if (target.kind === "skill") {
    if (skillLevelOf(agent.skillLevels, target.skill) === "never") {
      return invalid("tool", "Cette skill est réglée sur « Jamais » : elle n'a pas été demandée.");
    }
    return ok({ kind: "skill", skill: target.skill, level: "auto" });
  }
  const { capability } = target;
  if (!allowedLevelsFor(capability).includes("auto")) {
    return invalid("tool", "Cette capacité ne peut jamais être automatique.");
  }
  if (isUnrestrictedAgent(agent)) {
    return conflict(
      "agent_not_restricted",
      "Cet agent n'est pas restreint : utilisez « Restreindre » d'abord.",
    );
  }
  if (capabilityLevelsOf(agent)[capability] === "never") {
    return invalid("tool", "Cette capacité est réglée sur « Jamais » : elle n'a pas été demandée.");
  }
  return ok({ kind: "capability", capability, level: "auto" });
}

/**
 * « Toujours autoriser » (#207) : passe en « Automatique » le droit désigné par `alwaysAllowTarget`
 * (capacité, connecteur ou skill) ; mêmes refus. Un connecteur ne modifie pas l'agent (#290).
 */
export function alwaysAllow(
  agent: Agent,
  toolName: string,
  input: unknown,
  now: number,
): Result<{ readonly agent: Agent; readonly grant: AlwaysAllowGrant }, OrganisationError> {
  const grant = alwaysAllowTarget(agent, toolName, input);
  if (!grant.ok) return grant;
  if (grant.value.kind === "connector") {
    // Pour la tâche seulement : la fiche de l'agent ne change pas (le bridge relève le droit en session).
    return ok({ agent, grant: grant.value });
  }
  if (grant.value.kind === "skill") {
    const { skill } = grant.value;
    const updated = setAgentSkillLevels(agent, { ...agent.skillLevels, [skill]: "auto" }, now);
    if (!updated.ok) return updated;
    return ok({ agent: updated.value, grant: grant.value });
  }
  const levels = capabilityLevelsOf(agent);
  const { capability } = grant.value;
  const policy = toolPolicyForLevels({ ...levels, [capability]: "auto" });
  return ok({
    agent: { ...agent, ...policy, updatedAt: now },
    grant: grant.value,
  });
}
