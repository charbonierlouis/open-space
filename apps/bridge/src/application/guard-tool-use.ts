import path from "node:path";
import type { McpServerRef } from "../domain/connectors/mcp-server-source";
import {
  decideToolUse,
  gitWriteDenial,
  outsideWorkspaceDenial,
  type ToolDecision,
  type ToolDenial,
  type ToolPolicy,
} from "../domain/permissions/tool-guard";
import {
  fileToolTargets,
  globHasParentReference,
  globStaticPrefix,
  isWriteTool,
  writtenPaths,
} from "../domain/permissions/tool-catalog";
import { isInside } from "../domain/workspace/path-segments";
import { isAutoExecutedSegment, isGitSegment } from "../domain/workspace/protected-paths";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

export interface ToolGuardOptions extends ToolPolicy {
  /**
   * Dossier de travail de la session (réel, dans la racine). Les outils fichiers y sont confinés :
   * un agent d'un bureau n'accède pas au dossier d'un autre bureau de la même racine.
   */
  cwd: string;
}

/**
 * Garde d'un appel d'outil : établit les faits qui dépendent du disque (confinement, fichiers
 * auto-exécutés) via le port, puis applique la décision pure du domaine.
 */
export function guardToolUse(
  fs: WorkspaceFileSystem,
  options: ToolGuardOptions,
  toolName: string,
  input: unknown,
  annotatedReadOnly = false,
  mcpServer?: McpServerRef,
): ToolDecision {
  return decideToolUse(
    options,
    toolName,
    {
      confinementDenial: checkConfinement(fs, options, toolName, input),
      writesAutoExecutedFile: writesAutoExecutedFile(fs, options, toolName, input),
      annotatedReadOnly,
      ...(mcpServer === undefined ? {} : { mcpServer }),
    },
    input,
  );
}

/** Vrai si le chemin (relatif au `cwd`, éventuellement inexistant) reste dans le dossier de travail. */
function isInsideCwd(fs: WorkspaceFileSystem, cwd: string, target: string): boolean {
  const root = fs.realPath(cwd);
  if (root === null) return false;
  const real = fs.resolveTarget(cwd, target);
  return real !== null && isInside(root, real, path.sep);
}

/** Segments du chemin réel visé, relatifs au dossier de travail (vide si non résoluble). */
function relativeSegments(fs: WorkspaceFileSystem, cwd: string, target: string): string[] {
  const real = fs.resolveTarget(cwd, target);
  if (real === null) return [];
  return path
    .relative(cwd, real)
    .split(path.sep)
    .filter((s) => s !== "");
}

/** Refus définitif si un outil fichier vise un chemin hors du dossier de travail, sinon `null`. */
export function checkConfinement(
  fs: WorkspaceFileSystem,
  options: Pick<ToolGuardOptions, "cwd">,
  toolName: string,
  input: unknown,
): ToolDenial | null {
  const targets = fileToolTargets(toolName, input);
  if (!targets) return null;
  const outside = outsideWorkspaceDenial(toolName);

  for (const entry of targets.entries) {
    if (entry.kind === "invalid") return outside;
    if (!isInsideCwd(fs, options.cwd, entry.value)) return outside;
    // `.git/` (hooks, config…) : son contenu peut exécuter du code à la prochaine commande git
    // de l'utilisateur. Écriture refusée définitivement, liens symboliques compris.
    if (
      isWriteTool(toolName) &&
      relativeSegments(fs, options.cwd, entry.value).some(isGitSegment)
    ) {
      return gitWriteDenial(toolName);
    }
  }
  if (targets.missingRequired) return outside;

  // Glob : le motif peut lui-même viser un chemin absolu ou remonter (`../..`).
  const pattern =
    typeof input === "object" && input !== null
      ? (input as { pattern?: unknown }).pattern
      : undefined;
  if (toolName === "Glob" && typeof pattern === "string") {
    const base = path.isAbsolute(pattern) ? pattern : path.resolve(options.cwd, pattern);
    if (
      globHasParentReference(pattern) ||
      (path.isAbsolute(pattern) && !isInsideCwd(fs, options.cwd, globStaticPrefix(base)))
    ) {
      return outside;
    }
  }
  return null;
}

/** Vrai si un outil d'écriture vise un fichier exécuté automatiquement (`AUTO_EXECUTED_PATHS`). */
export function writesAutoExecutedFile(
  fs: WorkspaceFileSystem,
  options: Pick<ToolGuardOptions, "cwd">,
  toolName: string,
  input: unknown,
): boolean {
  // N'importe où dans l'arborescence (un sous-projet a aussi son .vscode / .envrc).
  return writtenPaths(toolName, input).some((value) =>
    relativeSegments(fs, options.cwd, value).some(isAutoExecutedSegment),
  );
}
