import type { ClaudeConnectorScope } from "@open-space/shared/domain";

/**
 * Famille d'un serveur MCP, décidée sur le champ `source` du SDK : jamais sur le nom ni sur le
 * préfixe d'un outil (« key trust on `source` »).
 *  - `sdk` : serveur en processus enregistré par le bridge (verdict, navigateur…) ;
 *  - `plugin` : serveur livré par un plugin ;
 *  - une portée de connecteur (`user`, `claudeai`, `managed`) ;
 *  - `refused` : toute autre source (`project`, `local`, `dynamic`, `agent`, inconnue, absente).
 */
export type McpServerSourceClass = "sdk" | "plugin" | ClaudeConnectorScope | "refused";

export function classifyMcpServerSource(source: string | undefined): McpServerSourceClass {
  switch (source) {
    case "sdk":
      return "sdk";
    case "plugin":
      return "plugin";
    case "user":
      return "user";
    case "claudeai":
      return "claudeai";
    case "managed":
    case "enterprise":
      return "managed";
    default:
      return "refused";
  }
}

/**
 * Serveur MCP désigné par un appel d'outil (`mcp_server` du crochet `PreToolUse`) : son nom brut dans
 * la configuration et sa source. La confiance se décide sur ce couple, jamais sur le nom de l'outil.
 */
export interface McpServerRef {
  name: string;
  source: string | undefined;
}

/** Le serveur de cette source est-il un connecteur Claude Code (user, claudeai, managed) ? */
export function isConnectorSource(source: string | undefined): boolean {
  const kind = classifyMcpServerSource(source);
  return kind === "user" || kind === "claudeai" || kind === "managed";
}

/** Portée de connecteur d'une source (`enterprise` → `managed`), `undefined` pour toute autre source. */
export function connectorScopeOf(source: string | undefined): ClaudeConnectorScope | undefined {
  const kind = classifyMcpServerSource(source);
  return kind === "user" || kind === "claudeai" || kind === "managed" ? kind : undefined;
}
