import type { ToolApprovalPolicy } from "@open-space/shared/domain";
import { autoApprovedTools } from "./approval-policy";

/**
 * Outils intégrés PERMIS à un agent dont la liste `requestableTools` est présente (#69) : ses outils
 * auto-approuvés (`allowedTools`, plus la lecture seule en `auto_read_only`) et ceux qu'il peut
 * demander. Tout autre outil intégré est interdit.
 */
export function permittedTools(
  allowedTools: readonly string[],
  requestableTools: readonly string[],
  toolApproval: ToolApprovalPolicy,
): string[] {
  return [...new Set([...autoApprovedTools(allowedTools, toolApproval), ...requestableTools])];
}

/**
 * Outils de fonctionnement choisis par le bridge : sans effet hors de la session, ils ne relèvent
 * d'aucune capacité d'agent et ne sont jamais interdits (`ToolSearch` charge les outils différés,
 * `TodoWrite` tient la liste de tâches, les ressources MCP et `Skill` n'existent qu'avec un
 * connecteur ou un plugin chargé).
 */
export const OPERATING_TOOLS: readonly string[] = [
  "ToolSearch",
  "TodoWrite",
  "ListMcpResourcesTool",
  "ReadMcpResourceTool",
  "Skill",
];

/** Outils de fonctionnement présentés au modèle selon ce que la session charge. */
export function operatingTools(loaded: { connector: boolean; plugin: boolean }): string[] {
  return [
    "ToolSearch",
    "TodoWrite",
    ...(loaded.connector ? ["ListMcpResourcesTool", "ReadMcpResourceTool"] : []),
    ...(loaded.plugin ? ["Skill"] : []),
  ];
}

/** Préfixe des outils MCP : gouvernés par `task.assign.tools`, jamais par les capacités. */
const MCP_PREFIX = "mcp__";

/**
 * Vrai si l'outil est interdit : la liste `requestableTools` est présente, l'outil est un outil
 * intégré (ni MCP, ni de fonctionnement) et n'est pas permis.
 */
export function isForbiddenTool(
  policy: {
    allowedTools: readonly string[];
    requestableTools?: readonly string[];
    toolApproval: ToolApprovalPolicy;
  },
  toolName: string,
): boolean {
  if (policy.requestableTools === undefined) return false;
  if (toolName.startsWith(MCP_PREFIX) || OPERATING_TOOLS.includes(toolName)) return false;
  return !permittedTools(
    policy.allowedTools,
    policy.requestableTools,
    policy.toolApproval,
  ).includes(toolName);
}
