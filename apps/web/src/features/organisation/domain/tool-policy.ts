import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import {
  AGENT_CAPABILITIES,
  CAPABILITY_TOOLS,
  READ_ONLY_TOOLS,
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

const ASKED_CAPABILITIES = ["edit", "web", "commands"] as const;

/**
 * Règle de sécurité des profils : seule la lecture (`READ_ONLY_TOOLS`) est auto-approuvée.
 * `allowedTools` signifie « exécuté sans demande » : modifier, web et commandes n'y figurent jamais
 * et passent par la demande d'autorisation (`ask_always`). `requestableTools` liste ce qui peut être
 * demandé ; un outil hors des deux listes est interdit (#69), sans demande. `auto_read_only` n'est
 * choisi que si l'agent ne fait que lire.
 */
export function toolPolicyFor(capabilities: readonly AgentCapability[]): ToolPolicy {
  const reads = capabilities.includes("read");
  const requestableTools = ASKED_CAPABILITIES.filter((capability) =>
    capabilities.includes(capability),
  ).flatMap((capability) => CAPABILITY_TOOLS[capability]);
  return {
    allowedTools: reads ? [...READ_ONLY_TOOLS] : [],
    requestableTools,
    toolApproval: reads && requestableTools.length === 0 ? "auto_read_only" : "ask_always",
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
