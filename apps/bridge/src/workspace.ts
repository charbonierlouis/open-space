// Façade (migration vers Clean Architecture, #25) : la logique vit dans `domain/workspace`,
// `application/resolve-working-directory` et `infrastructure/fs`. Supprimée à l'étape 7.
import path from "node:path";
import { isInside as isInsideSegments } from "./domain/workspace/path-segments";
import {
  resolveWorkingDirectory as resolveWorkingDirectoryWith,
  type WorkingDirectoryResult,
} from "./application/resolve-working-directory";
import type { WorkspaceFileSystem } from "./application/ports/workspace-file-system";
import { NodeWorkspaceFileSystem } from "./infrastructure/fs/node-workspace-file-system";

export type { WorkingDirectoryResult };

const nodeFs = new NodeWorkspaceFileSystem();

/** Vrai si `candidate` est `root` ou un descendant (séparateur exigé : `/racine-evil` est hors de `/racine`). */
export function isInside(root: string, candidate: string): boolean {
  return isInsideSegments(root, candidate, path.sep);
}

/**
 * Vrai si le chemin (relatif au `cwd`, éventuellement inexistant) reste dans `workspaceRoot` :
 * `realpath` de l'ancêtre existant le plus proche (liens symboliques suivis), puis reste du
 * chemin rajouté. Un lien symbolique pendant (cible absente) est refusé.
 */
export function isPathInsideWorkspace(workspaceRoot: string, cwd: string, target: string): boolean {
  const root = nodeFs.realPath(workspaceRoot);
  if (root === null) return false;
  const real = nodeFs.resolveTarget(cwd, target);
  return real !== null && isInside(root, real);
}

/** Chemin réel visé par `target` (voir `WorkspaceFileSystem.resolveTarget`). */
export function resolveTargetRealPath(cwd: string, target: string): string | null {
  return nodeFs.resolveTarget(cwd, target);
}

/** Confine un `workingDirectory` (non fiable) à la racine autorisée. */
export function resolveWorkingDirectory(
  workspaceRoot: string,
  workingDirectory: string,
  fs: WorkspaceFileSystem = nodeFs,
): WorkingDirectoryResult {
  return resolveWorkingDirectoryWith(fs, workspaceRoot, workingDirectory);
}
