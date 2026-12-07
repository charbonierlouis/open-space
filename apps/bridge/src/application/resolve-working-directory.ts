import path from "node:path";
import { isInside } from "../domain/workspace/path-segments";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

export type WorkingDirectoryResult = { ok: true; path: string } | { ok: false; message: string };

/**
 * Confine un `workingDirectory` (non fiable) à la racine autorisée : résolution relative à la
 * racine, chemin réel (liens symboliques suivis), puis le résultat doit être la racine ou l'un de
 * ses descendants et être un dossier. Un dossier **manquant** sous la racine est créé (#161 : le
 * bureau par défaut pointe vers un dossier qui n'existe pas encore sur un poste neuf), à condition
 * que sa cible réelle (ancêtre existant résolu, lien pendant refusé) reste dans la racine et que cet
 * ancêtre soit un dossier ; le chemin réel est revérifié après la création. Les messages d'erreur ne contiennent jamais le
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
  const requested = path.resolve(root, workingDirectory);
  if (fs.realPath(requested) === null && !createInsideRoot(fs, root, requested)) return denied;
  const real = fs.realPath(requested);
  if (real === null || !isInside(root, real, path.sep)) return denied;
  if (!fs.isDirectory(real)) return denied;
  return { ok: true, path: real };
}

/** Crée `requested` (absent) si sa cible réelle reste sous `root` et part d'un dossier existant. */
function createInsideRoot(fs: WorkspaceFileSystem, root: string, requested: string): boolean {
  const target = fs.resolveTarget(root, requested);
  if (target === null || !isInside(root, target, path.sep)) return false;
  let ancestor = path.dirname(target);
  while (fs.realPath(ancestor) === null) ancestor = path.dirname(ancestor);
  if (!fs.isDirectory(ancestor)) return false;
  try {
    fs.ensureDirectory(target);
    return true;
  } catch {
    return false;
  }
}
