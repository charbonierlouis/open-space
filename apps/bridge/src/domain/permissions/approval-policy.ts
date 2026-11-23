import { READ_ONLY_TOOLS, type ToolApprovalPolicy } from "@open-space/shared/domain";

/** Outils exécutés sans demande : `allowedTools`, plus la lecture seule en `auto_read_only`. */
export function autoApprovedTools(
  allowedTools: readonly string[],
  toolApproval: ToolApprovalPolicy,
): string[] {
  return [
    ...new Set([...allowedTools, ...(toolApproval === "auto_read_only" ? READ_ONLY_TOOLS : [])]),
  ];
}
