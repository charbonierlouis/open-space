import { AUTO_EXECUTED_PATHS, isAutoExecutedSegment } from "@open-space/shared/domain";

// Fichiers auto-exécutés : liste et règle partagées avec le site (shared kernel, Permissions).
export { AUTO_EXECUTED_PATHS, isAutoExecutedSegment };

/** Dossier `.git` : ses hooks exécuteraient du code hors du dossier de travail. */
const GIT_DIRNAME = ".git";

/** Vrai si le segment est le dossier `.git`. */
export function isGitSegment(segment: string): boolean {
  return segment === GIT_DIRNAME;
}
