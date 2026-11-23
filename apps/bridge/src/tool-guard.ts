// Façade (migration vers Clean Architecture, #25) : la décision vit dans `domain/permissions` et
// `application/guard-tool-use`, le format du hook du SDK dans `infrastructure/claude-sdk`. Elle
// disparaît à l'étape 7.
import { guardToolUse, type ToolGuardOptions } from "./application/guard-tool-use";
import type { WorkspaceFileSystem } from "./application/ports/workspace-file-system";
import { autoApprovedTools } from "./domain/permissions/approval-policy";
import type { ToolDecision } from "./domain/permissions/tool-guard";
import { buildPreToolUseHook } from "./infrastructure/claude-sdk/pre-tool-use-hook";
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

/** Hook `PreToolUse` du SDK pour la garde d'outils (voir `buildPreToolUseHook`). */
export function buildToolGuardHook(
  options: ToolGuardOptions,
  fs: WorkspaceFileSystem = nodeFs,
): ReturnType<typeof buildPreToolUseHook> {
  return buildPreToolUseHook(async (call) => decideToolUse(options, call.tool, call.input, fs));
}
