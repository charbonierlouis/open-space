import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import { READ_ONLY_TOOLS, type ToolApprovalPolicy } from "@open-space/shared";
import path from "node:path";
import { isPathInsideWorkspace, resolveTargetRealPath } from "./workspace";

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

/** Outils qui écrivent dans un fichier. */
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/**
 * Fichiers et dossiers (relatifs au dossier de travail) dont le contenu s'exécute tout seul chez
 * l'utilisateur, hors de tout confinement : à l'ouverture de l'éditeur, à l'entrée dans le dossier,
 * à un commit… Une écriture y est toujours soumise à l'utilisateur, même pour un outil autorisé.
 */
const AUTO_EXECUTED_PATHS = [".envrc", ".vscode", ".idea", ".husky", ".devcontainer"];

export interface ToolGuardOptions {
  /** Racine autorisée (déjà résolue par `resolveWorkspaceRoot`). */
  workspaceRoot: string;
  /**
   * Dossier de travail de la session (réel, dans la racine). Les outils fichiers y sont confinés :
   * un agent d'un bureau n'accède pas au dossier d'un autre bureau de la même racine.
   */
  cwd: string;
  /** Outils exécutés sans demande de l'agent. */
  allowedTools: readonly string[];
  /** Sort des autres outils : demande à l'utilisateur, sauf lecture seule en `auto_read_only`. */
  toolApproval: ToolApprovalPolicy;
}

/** Outils interactifs inutilisables : la session n'a pas d'interface pour y répondre. */
const INTERACTIVE_TOOLS = new Set(["AskUserQuestion", "EnterPlanMode", "ExitPlanMode"]);

/** Outils exécutés sans demande : `allowedTools`, plus la lecture seule en `auto_read_only`. */
export function autoApprovedTools(
  allowedTools: readonly string[],
  toolApproval: ToolApprovalPolicy,
): string[] {
  return [
    ...new Set([...allowedTools, ...(toolApproval === "auto_read_only" ? READ_ONLY_TOOLS : [])]),
  ];
}

type Decision =
  | { decision: "deny"; reason: string }
  /** À soumettre à l'utilisateur (via `canUseTool`). */
  | { decision: "ask" }
  | { decision: "none" };

/**
 * Décision pure (testable) pour un appel d'outil. Ordre : confinement (refus définitif, même pour
 * un outil non listé), outil interactif (refus, même s'il figure dans `allowedTools`), outil
 * auto-approuvé (`none` : `allowedTools` tranche), sinon `ask`.
 */
export function decideToolUse(
  options: ToolGuardOptions,
  toolName: string,
  input: unknown,
): Decision {
  const confinement = checkConfinement(options, toolName, input);
  if (confinement) return confinement;
  // Écriture dans un fichier exécuté automatiquement : toujours demander (avant l'auto-approbation).
  if (writesAutoExecutedFile(options, toolName, input)) return { decision: "ask" };
  if (INTERACTIVE_TOOLS.has(toolName)) {
    return {
      decision: "deny",
      reason: `L'outil « ${toolName} » n'est pas disponible : cette session n'a pas d'interface pour interagir. Décide seul, ou termine en expliquant ce qui te manque.`,
    };
  }
  if (autoApprovedTools(options.allowedTools, options.toolApproval).includes(toolName)) {
    return { decision: "none" };
  }
  return { decision: "ask" };
}

/** Refus définitif si un outil fichier vise un chemin hors du dossier de travail, sinon `null`. */
function checkConfinement(
  options: ToolGuardOptions,
  toolName: string,
  input: unknown,
): { decision: "deny"; reason: string } | null {
  const spec = FILE_TOOL_PATH_FIELDS[toolName];
  if (!spec) return null;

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
    // `.git/` (hooks, config…) : son contenu peut exécuter du code à la prochaine commande git
    // de l'utilisateur. Écriture refusée définitivement, liens symboliques compris.
    if (WRITE_TOOLS.has(toolName) && relativeSegments(options.cwd, value).includes(".git")) {
      return {
        decision: "deny",
        reason: `L'outil « ${toolName} » ne peut pas modifier le dossier .git (ses hooks exécuteraient du code hors du dossier de travail).`,
      };
    }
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
  return null;
}

/** Segments du chemin réel visé, relatifs au dossier de travail (vide si non résoluble). */
function relativeSegments(cwd: string, target: string): string[] {
  const real = resolveTargetRealPath(cwd, target);
  if (real === null) return [];
  return path
    .relative(cwd, real)
    .split(path.sep)
    .filter((s) => s !== "");
}

/** Vrai si un outil d'écriture vise un fichier exécuté automatiquement (`AUTO_EXECUTED_PATHS`). */
function writesAutoExecutedFile(
  options: ToolGuardOptions,
  toolName: string,
  input: unknown,
): boolean {
  if (!WRITE_TOOLS.has(toolName)) return false;
  const spec = FILE_TOOL_PATH_FIELDS[toolName];
  if (!spec || typeof input !== "object" || input === null) return false;
  const record = input as Record<string, unknown>;
  return spec.fields.some((field) => {
    const value = record[field];
    if (typeof value !== "string" || value === "") return false;
    const segments = relativeSegments(options.cwd, value);
    // N'importe où dans l'arborescence (un sous-projet a aussi son .vscode / .envrc).
    return segments.some((s) => AUTO_EXECUTED_PATHS.includes(s));
  });
}

/**
 * Hook `PreToolUse` : voit TOUS les appels d'outils de la session, avant le mode de permission et
 * `allowedTools`. Ne renvoie jamais `allow` : sans décision, `allowedTools` auto-approuve ;
 * `ask` renvoie à `canUseTool`.
 *
 * Limite assumée : le confinement porte sur le dossier de départ et les outils fichiers ; un outil
 * Bash autorisé dispose des droits complets de l'utilisateur (sandbox Bash : issue #21).
 */
export function buildToolGuardHook(options: ToolGuardOptions): HookCallback {
  return async (hookInput) => {
    if (hookInput.hook_event_name !== "PreToolUse") return {};
    const result = decideToolUse(options, hookInput.tool_name, hookInput.tool_input);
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
