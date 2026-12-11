import {
  AGENT_CAPABILITIES,
  CAPABILITY_TOOLS,
  READ_ONLY_TOOLS,
  type AgentCapability,
  type ToolApprovalPolicy,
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

/** Capacités non cochées, dans l'ordre d'affichage : ce que l'interface appelle « Jamais ». */
export function forbiddenCapabilities(capabilities: readonly AgentCapability[]): AgentCapability[] {
  return AGENT_CAPABILITIES.filter((capability) => !capabilities.includes(capability));
}

/** Outil MCP : connecteur, plugin, navigateur ou outil interne, gouverné par `task.assign.tools`. */
const MCP_PREFIX = "mcp__";

/**
 * Un outil intégré est-il interdit à cet agent ? Outils permis = `allowedTools` ∪ `requestableTools`
 * ∪ lecture seule en `auto_read_only`. Sans `requestableTools` (agent créé avant #69), rien n'est
 * interdit : ancien comportement. Les outils MCP ne sont jamais concernés.
 */
export function isForbiddenTool(
  agent: {
    readonly allowedTools: readonly string[];
    readonly requestableTools?: readonly string[] | undefined;
    readonly toolApproval: ToolApprovalPolicy;
  },
  tool: string,
): boolean {
  if (agent.requestableTools === undefined || tool.startsWith(MCP_PREFIX)) return false;
  if (agent.allowedTools.includes(tool) || agent.requestableTools.includes(tool)) return false;
  return !(agent.toolApproval === "auto_read_only" && READ_ONLY_TOOLS.includes(tool));
}
