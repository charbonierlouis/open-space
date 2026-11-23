import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import path from "node:path";
import { isPathInsideWorkspace } from "./workspace";

/**
 * Outils de fichiers confinés au dossier de travail de la session, avec les champs d'`input` qui contiennent un
 * chemin. `optional` : champ absent = dossier de travail (Glob/Grep/LS).
 */
const FILE_TOOL_PATH_FIELDS: Record<string, { fields: string[]; optional: boolean }> = {
  Read: { fields: ["file_path"], optional: false },
  Write: { fields: ["file_path"], optional: false },
  Edit: { fields: ["file_path"], optional: false },
  MultiEdit: { fields: ["file_path"], optional: false },
  NotebookEdit: { fields: ["notebook_path"], optional: false },
  Glob: { fields: ["path"], optional: true },
  Grep: { fields: ["path"], optional: true },
  LS: { fields: ["path"], optional: true },
};

export interface ToolGuardOptions {
  /** Racine autorisée (déjà résolue par `resolveWorkspaceRoot`). */
  workspaceRoot: string;
  /**
   * Dossier de travail de la session (réel, dans la racine). Les outils fichiers y sont confinés :
   * un agent d'un bureau n'accède pas au dossier d'un autre bureau de la même racine.
   */
  cwd: string;
  /** Outils autorisés de l'agent. */
  allowedTools: readonly string[];
}

type Decision = { decision: "deny"; reason: string } | { decision: "none" };

/** Décision pure (testable) pour un appel d'outil ; `none` = laisser `allowedTools` trancher. */
export function decideToolUse(
  options: ToolGuardOptions,
  toolName: string,
  input: unknown,
): Decision {
  if (!options.allowedTools.includes(toolName)) {
    // Point d'extension de l'issue #4 : remplacer ce refus par `ask` (relayé à `canUseTool`, donc
    // à `permission.request`) pour demander à l'utilisateur. Ne jamais répondre `allow` ici.
    return {
      decision: "deny",
      reason: `L'outil « ${toolName} » n'est pas autorisé pour cet agent. Utilise uniquement : ${options.allowedTools.join(", ") || "(aucun outil)"}.`,
    };
  }
  const spec = FILE_TOOL_PATH_FIELDS[toolName];
  if (!spec) return { decision: "none" };

  const record =
    typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const outside = {
    decision: "deny",
    reason: `L'outil « ${toolName} » ne peut accéder qu'au dossier de travail de cette tâche.`,
  } as const;

  let found = false;
  for (const field of spec.fields) {
    const value = record[field];
    if (value === undefined || value === null || value === "") continue;
    found = true;
    if (typeof value !== "string") return outside;
    // `~` est développé en dossier personnel par les outils de Claude Code : refusé d'office
    // (sinon `~/.bashrc` serait vu comme `<cwd>/~/.bashrc`).
    if (value.startsWith("~")) return outside;
    if (!isPathInsideWorkspace(options.cwd, options.cwd, value)) return outside;
  }
  if (!found && !spec.optional) return outside;

  // Glob : le motif peut lui-même viser un chemin absolu ou remonter (`../..`).
  if (toolName === "Glob" && typeof record.pattern === "string") {
    const pattern = record.pattern;
    const base = path.isAbsolute(pattern) ? pattern : path.resolve(options.cwd, pattern);
    // Toute occurrence de `..` est refusée, y compris dans une alternative entre accolades
    // (`{../..,x}/*`) que le moteur de glob développerait en remontée de dossier.
    const hasParentSegment = pattern.includes("..") || pattern.startsWith("~");
    const staticPart = base.split(/[*?[{]/)[0] ?? base;
    if (
      hasParentSegment ||
      (path.isAbsolute(pattern) && !isPathInsideWorkspace(options.cwd, options.cwd, staticPart))
    ) {
      return outside;
    }
  }
  return { decision: "none" };
}

/**
 * Hook `PreToolUse` : voit TOUS les appels d'outils de la session, avant le mode de permission et
 * `allowedTools`. Ne renvoie jamais `allow` : sans décision, `allowedTools` auto-approuve et le
 * reste passe par `canUseTool`.
 *
 * Limite assumée : le confinement porte sur le dossier de départ et les outils fichiers ; un outil
 * Bash autorisé dispose des droits complets de l'utilisateur (sandbox Bash : issue #21).
 */
export function buildToolGuardHook(options: ToolGuardOptions): HookCallback {
  return async (hookInput) => {
    if (hookInput.hook_event_name !== "PreToolUse") return {};
    const result = decideToolUse(options, hookInput.tool_name, hookInput.tool_input);
    if (result.decision === "none") return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: result.reason,
      },
    };
  };
}
