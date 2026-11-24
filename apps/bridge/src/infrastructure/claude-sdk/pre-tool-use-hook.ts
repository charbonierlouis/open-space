import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import type { ToolCall } from "../../application/ports/agent-session-launcher";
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
): HookCallback {
  return async (hookInput) => {
    if (hookInput.hook_event_name !== "PreToolUse") return {};
    const result = await guard({ tool: hookInput.tool_name, input: hookInput.tool_input });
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
