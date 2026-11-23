import { realpathSync, statSync } from "node:fs";
import path from "node:path";

export type WorkingDirectoryResult = { ok: true; path: string } | { ok: false; message: string };

/**
 * Confine un `workingDirectory` (non fiable) à la racine autorisée : résolution relative à la
 * racine, `realpath` (liens symboliques suivis), puis le résultat doit être la racine ou l'un de
 * ses descendants, exister et être un dossier. Les messages d'erreur ne contiennent jamais le
 * chemin résolu (pas de fuite d'information sur le système de fichiers hors racine).
 * Synchrone volontairement : la vérification et la réservation du slot restent atomiques.
 */
export function resolveWorkingDirectory(
  workspaceRoot: string,
  workingDirectory: string,
): WorkingDirectoryResult {
  const denied = {
    ok: false,
    message: "dossier de travail hors de la racine autorisée, inexistant ou invalide",
  } as const;
  if (workingDirectory.includes("\0")) return denied;
  let root: string;
  let real: string;
  try {
    root = realpathSync(workspaceRoot);
    real = realpathSync(path.resolve(root, workingDirectory));
  } catch {
    return denied;
  }
  if (real !== root && !real.startsWith(root + path.sep)) return denied;
  try {
    if (!statSync(real).isDirectory()) return denied;
  } catch {
    return denied;
  }
  return { ok: true, path: real };
}
