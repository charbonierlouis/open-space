// Façade (migration vers Clean Architecture, #25) : la décision vit dans `domain/permissions` et
// `application/guard-tool-use` ; il ne reste ici que le format du hook du SDK (étape 4 : adapter SDK).
import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import type { WorkspaceFileSystem } from "./application/ports/workspace-file-system";
import { guardToolUse, type ToolGuardOptions } from "./application/guard-tool-use";
import { autoApprovedTools } from "./domain/permissions/approval-policy";
import type { ToolDecision } from "./domain/permissions/tool-guard";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";

export { autoApprovedTools };
export type { ToolGuardOptions };

const nodeFs = new NodeWorkspaceFileSystem();

/**
 * Décision pour un appel d'outil. Ordre : confinement (refus définitif, même pour un outil non
 * listé), outil interactif (refus, même s'il figure dans `allowedTools`), outil auto-approuvé
 * (`none` : `allowedTools` tranche), sinon `ask`.
 */
export function decideToolUse(
  options: ToolGuardOptions,
  toolName: string,
  input: unknown,
  fs: WorkspaceFileSystem = nodeFs,
): ToolDecision {
  return guardToolUse(fs, options, toolName, input);
}

/**
 * Hook `PreToolUse` : voit TOUS les appels d'outils de la session, avant le mode de permission et
 * `allowedTools`. Ne renvoie jamais `allow` : sans décision, `allowedTools` auto-approuve ;
 * `ask` renvoie à `canUseTool`.
 *
 * Limite assumée : le confinement porte sur le dossier de départ et les outils fichiers ; un outil
 * Bash autorisé dispose des droits complets de l'utilisateur (sandbox Bash : issue #21).
 */
export function buildToolGuardHook(
  options: ToolGuardOptions,
  fs: WorkspaceFileSystem = nodeFs,
): HookCallback {
  return async (hookInput) => {
    if (hookInput.hook_event_name !== "PreToolUse") return {};
    const result = decideToolUse(options, hookInput.tool_name, hookInput.tool_input, fs);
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
