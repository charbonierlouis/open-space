import { lstatSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

/** Vrai si `candidate` est `root` ou un descendant (séparateur exigé : `/racine-evil` est hors de `/racine`). */
export function isInside(root: string, candidate: string): boolean {
  return (
    candidate === root || candidate.startsWith(root.endsWith(path.sep) ? root : root + path.sep)
  );
}

/**
 * Vrai si le chemin (relatif au `cwd`, éventuellement inexistant) reste dans `workspaceRoot` :
 * `realpath` de l'ancêtre existant le plus proche (liens symboliques suivis), puis reste du
 * chemin rajouté. Un lien symbolique pendant (cible absente) est refusé : l'écriture à travers lui
 * créerait le fichier à sa cible, potentiellement hors racine.
 */
export function isPathInsideWorkspace(workspaceRoot: string, cwd: string, target: string): boolean {
  let root: string;
  try {
    root = realpathSync(workspaceRoot);
  } catch {
    return false;
  }
  const real = resolveTargetRealPath(cwd, target);
  return real !== null && isInside(root, real);
}

/**
 * Chemin réel visé par `target` (relatif au `cwd`, éventuellement inexistant) : `realpath` de
 * l'ancêtre existant le plus proche, puis reste du chemin rajouté. `null` si le chemin contient un
 * octet nul ou traverse un lien symbolique pendant (l'écriture créerait le fichier à sa cible).
 */
export function resolveTargetRealPath(cwd: string, target: string): string | null {
  if (target.includes("\0")) return null;
  let current = path.resolve(cwd, target);
  const rest: string[] = [];
  for (;;) {
    try {
      const real = realpathSync(current);
      return path.join(real, ...rest.reverse());
    } catch {
      try {
        lstatSync(current);
        return null; // existe mais non résoluble : lien pendant
      } catch {
        // N'existe pas : on remonte au parent.
      }
    }
    const parent = path.dirname(current);
    if (parent === current) return null;
    rest.push(path.basename(current));
    current = parent;
  }
}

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
  if (!isInside(root, real)) return denied;
  try {
    if (!statSync(real).isDirectory()) return denied;
  } catch {
    return denied;
  }
  return { ok: true, path: real };
}
