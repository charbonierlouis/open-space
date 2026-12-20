import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import type { ToolCall } from "../../application/ports/agent-session-launcher";
import type { McpServerRef } from "../../domain/connectors/mcp-server-source";
import type { ToolDecision } from "../../domain/permissions/tool-guard";

/**
 * Hook `PreToolUse` du SDK : voit TOUS les appels d'outils de la session, avant le mode de
 * permission et `allowedTools`. Ne renvoie jamais `allow` : sans décision, `allowedTools`
 * auto-approuve ; `ask` renvoie à `canUseTool`.
 *
 * Limite assumée : le confinement porte sur le dossier de départ et les outils fichiers ; un outil
 * Bash autorisé dispose des droits complets de l'utilisateur (sandbox Bash : issue #33).
 */
export function buildPreToolUseHook(
  guard: (call: ToolCall) => Promise<ToolDecision>,
  /** Retient la provenance d'un appel MCP pour `canUseTool` (qui ne la reçoit pas), par `tool_use_id`. */
  rememberMcpServer?: (toolUseId: string, server: McpServerRef) => void,
): HookCallback {
  return async (hookInput) => {
    if (hookInput.hook_event_name !== "PreToolUse") return {};
    const { mcp_server: mcpServer } = hookInput;
    if (mcpServer !== undefined) {
      rememberMcpServer?.(hookInput.tool_use_id, {
        name: mcpServer.name,
        source: mcpServer.source,
      });
    }
    const result = await guard({
      tool: hookInput.tool_name,
      input: hookInput.tool_input,
      // Provenance du serveur MCP rapportée par le moteur : la confiance se décide sur la source.
      ...(mcpServer === undefined
        ? {}
        : { mcpServer: { name: mcpServer.name, source: mcpServer.source } }),
    });
    if (result.decision === "none") return {};
    if (result.decision === "ask") {
      // `ask` (jamais `allow`) force le passage par `canUseTool`, donc par `permission.request`.
      return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" } };
    }
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: result.reason,
      },
    };
  };
}
