import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import {
  AGENT_CAPABILITIES,
  CAPABILITY_TOOLS,
  isForbiddenTool,
  type AgentCapability,
  type ToolApprovalPolicy,
  type ToolPermissions,
} from "@open-space/shared/domain";

/** Outils d'un agent dérivés de ses capacités cochées (règle « capacité → outils » du shared kernel). */
export interface ToolPolicy {
  /** Exécutés sans demande : la lecture seule, jamais modifier, web ni commandes. */
  readonly allowedTools: readonly string[];
  /** Outils que l'agent peut DEMANDER (#69) : les capacités cochées hors lecture. Tout le reste est interdit. */
  readonly requestableTools: readonly string[];
  readonly toolApproval: ToolApprovalPolicy;
}

/** Niveau d'une capacité : refusée, demandée à l'utilisateur, ou exécutée sans demande. */
export type CapabilityLevel = "never" | "ask" | "auto";
export type CapabilityLevels = Readonly<Record<AgentCapability, CapabilityLevel>>;

const LEVEL_IDS: readonly CapabilityLevel[] = ["never", "ask", "auto"];

/** Nom de chaque niveau, tel que l'utilisateur le lit (une seule table : interface et messages). */
export const LEVEL_NAMES = {
  never: "Jamais",
  ask: "Vous demande avant",
  auto: "Automatique",
} as const satisfies Record<CapabilityLevel, string>;

/** Au moins une capacité n'est pas « Jamais » : un agent sans aucune capacité n'a rien à faire. */
export const hasAnyCapability = (levels: CapabilityLevels): boolean =>
  AGENT_CAPABILITIES.some((capability) => levels[capability] !== "never");

/** Niveaux permis par capacité : le web ne s'exécute jamais sans demande (fuite de données possible). */
const ALLOWED_LEVELS: Readonly<Record<AgentCapability, readonly CapabilityLevel[]>> = {
  read: LEVEL_IDS,
  edit: LEVEL_IDS,
  web: ["never", "ask"],
  commands: LEVEL_IDS,
};

/** Niveaux qu'on peut choisir pour une capacité, du plus prudent au plus libre (le web n'a pas « auto »). */
export const allowedLevelsFor = (capability: AgentCapability): readonly CapabilityLevel[] =>
  ALLOWED_LEVELS[capability];

/**
 * Politique d'outils dérivée d'un niveau par capacité : `auto` place les outils de la capacité dans
 * `allowedTools` (exécutés sans demande), `ask` dans `requestableTools` (demandés à l'utilisateur),
 * `never` nulle part (refus sans demande, #69). `auto_read_only` n'est choisi que si la lecture est
 * automatique et que rien n'est à demander ; sinon `ask_always`.
 */
export function toolPolicyForLevels(levels: CapabilityLevels): ToolPolicy {
  const toolsAt = (level: CapabilityLevel) =>
    AGENT_CAPABILITIES.filter((capability) => levels[capability] === level).flatMap(
      (capability) => CAPABILITY_TOOLS[capability],
    );
  const requestableTools = toolsAt("ask");
  return {
    allowedTools: toolsAt("auto"),
    requestableTools,
    toolApproval:
      levels.read === "auto" && requestableTools.length === 0 ? "auto_read_only" : "ask_always",
  };
}

/**
 * Règle des profils à l'embauche : la lecture est automatique, les autres capacités cochées se
 * demandent (`ask_always`), les non cochées sont interdites. Raccourci de `toolPolicyForLevels`.
 */
export function toolPolicyFor(capabilities: readonly AgentCapability[]): ToolPolicy {
  const levelOf = (capability: AgentCapability): CapabilityLevel => {
    if (!capabilities.includes(capability)) return "never";
    return capability === "read" ? "auto" : "ask";
  };
  return toolPolicyForLevels({
    read: levelOf("read"),
    edit: levelOf("edit"),
    web: levelOf("web"),
    commands: levelOf("commands"),
  });
}

/**
 * Relit les niveaux d'un agent restreint (inverse de `toolPolicyForLevels`) : ce que l'agent peut
 * réellement faire. La lecture est automatique en `auto_read_only` même hors `allowedTools`.
 */
export function capabilityLevelsOf(policy: {
  readonly allowedTools: readonly string[];
  readonly requestableTools?: readonly string[] | undefined;
  readonly toolApproval: ToolApprovalPolicy;
}): CapabilityLevels {
  const levelOf = (capability: AgentCapability): CapabilityLevel => {
    const tools: readonly string[] = CAPABILITY_TOOLS[capability];
    const some = (list: readonly string[]) => tools.some((tool) => list.includes(tool));
    if (some(policy.allowedTools)) return "auto";
    if (capability === "read" && policy.toolApproval === "auto_read_only") return "auto";
    return some(policy.requestableTools ?? []) ? "ask" : "never";
  };
  return {
    read: levelOf("read"),
    edit: levelOf("edit"),
    web: levelOf("web"),
    commands: levelOf("commands"),
  };
}

const CAPABILITY_IDS = AGENT_CAPABILITIES.join(", ");

/**
 * Validation unique des capacités choisies (embauche d'un profil personnalisé et restriction d'un
 * agent, #185) : valeurs connues, au moins une, sans doublon. Rendues dans l'ordre d'affichage.
 * Les messages citent les identifiants de l'API.
 */
export function checkCapabilities(
  values: readonly string[],
): Result<AgentCapability[], OrganisationError> {
  if (values.length === 0) {
    return invalid("capabilities", `Choisissez au moins une capacité parmi : ${CAPABILITY_IDS}.`);
  }
  const known = AGENT_CAPABILITIES.filter((capability) => values.includes(capability));
  if (known.length !== values.length || new Set(values).size !== values.length) {
    return invalid("capabilities", `Capacités inconnues ou en double (${CAPABILITY_IDS}).`);
  }
  return ok(known);
}

/**
 * Validation des niveaux choisis pour un agent restreint : un niveau connu pour chacune des quatre
 * capacités (et aucune autre), le web jamais automatique, au moins une capacité qui n'est pas
 * « Jamais ».
 */
export function checkCapabilityLevels(
  values: Readonly<Record<string, unknown>>,
): Result<CapabilityLevels, OrganisationError> {
  if (Object.keys(values).some((key) => !(AGENT_CAPABILITIES as readonly string[]).includes(key))) {
    return invalid("levels", `Capacités inconnues (${CAPABILITY_IDS}).`);
  }
  const levels: Partial<Record<AgentCapability, CapabilityLevel>> = {};
  for (const capability of AGENT_CAPABILITIES) {
    const value = values[capability];
    if (!LEVEL_IDS.some((level) => level === value)) {
      return invalid(
        `levels.${capability}`,
        `Choisissez un niveau parmi : ${LEVEL_IDS.map((level) => LEVEL_NAMES[level]).join(", ")}.`,
      );
    }
    if (!ALLOWED_LEVELS[capability].some((level) => level === value)) {
      return invalid(
        `levels.${capability}`,
        `Le niveau « ${LEVEL_NAMES[value as CapabilityLevel]} » n'est pas permis pour la capacité « ${capability} ».`,
      );
    }
    levels[capability] = value as CapabilityLevel;
  }
  const checked = levels as CapabilityLevels;
  if (!hasAnyCapability(checked)) {
    return invalid("levels", "Gardez au moins une capacité autre que « Jamais ».");
  }
  return ok(checked);
}

/** Capacités non cochées, dans l'ordre d'affichage : ce que l'interface appelle « Jamais ». */
export function forbiddenCapabilities(capabilities: readonly AgentCapability[]): AgentCapability[] {
  return AGENT_CAPABILITIES.filter((capability) => !capabilities.includes(capability));
}

/**
 * Un outil est-il interdit à cet agent ? Applique la règle du shared kernel (`isForbiddenTool` :
 * jamais un outil MCP ni de fonctionnement, faux pour un agent sans liste d'outils à demander). Un
 * agent inconnu n'interdit rien.
 */
export function isToolForbiddenForAgent(
  agentsByOffice: Readonly<Record<string, readonly (ToolPermissions & { readonly id: string })[]>>,
  agentId: string,
  tool: string,
): boolean {
  for (const agents of Object.values(agentsByOffice)) {
    const agent = agents.find((candidate) => candidate.id === agentId);
    if (agent) return isForbiddenTool(tool, agent);
  }
  return false;
}
