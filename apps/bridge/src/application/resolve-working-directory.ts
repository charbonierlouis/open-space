import path from "node:path";
import { isInside } from "../domain/workspace/path-segments";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

export type WorkingDirectoryResult = { ok: true; path: string } | { ok: false; message: string };

/**
 * Confine un `workingDirectory` (non fiable) à la racine autorisée : résolution relative à la
 * racine, chemin réel (liens symboliques suivis), puis le résultat doit être la racine ou l'un de
 * ses descendants, exister et être un dossier. Les messages d'erreur ne contiennent jamais le
 * chemin résolu (pas de fuite d'information sur le système de fichiers hors racine).
 * Synchrone volontairement : la vérification et la réservation du slot restent atomiques.
 */
export function resolveWorkingDirectory(
  fs: WorkspaceFileSystem,
  workspaceRoot: string,
  workingDirectory: string,
): WorkingDirectoryResult {
  const denied = {
    ok: false,
    message: "dossier de travail hors de la racine autorisée, inexistant ou invalide",
  } as const;
  if (workingDirectory.includes("\0")) return denied;
  const root = fs.realPath(workspaceRoot);
  if (root === null) return denied;
  const real = fs.realPath(path.resolve(root, workingDirectory));
  if (real === null || !isInside(root, real, path.sep)) return denied;
  if (!fs.isDirectory(real)) return denied;
  return { ok: true, path: real };
}
