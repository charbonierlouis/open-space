import path from "node:path";
import { assertWorkspaceRootAllowed } from "../domain/workspace/workspace-root";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/**
 * Crée la racine des espaces de travail si besoin et renvoie son chemin réel (liens symboliques
 * suivis). À appeler une fois au démarrage ; revérifie les interdits sur le chemin réel (un lien
 * symbolique ne doit pas permettre de viser `/` ou le dossier personnel).
 */
export function resolveWorkspaceRoot(fs: WorkspaceFileSystem, root: string, home: string): string {
  fs.ensureDirectory(root);
  const real = fs.realPath(root);
  if (real === null) throw new Error(`Racine des espaces de travail introuvable : ${root}`);
  const realHome = fs.realPath(home);
  if (realHome === null) throw new Error(`Dossier personnel introuvable : ${home}`);
  assertWorkspaceRootAllowed(real, realHome, path.sep);
  return real;
}
