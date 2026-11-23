/**
 * Fichiers et dossiers (relatifs au dossier de travail) dont le contenu s'exécute tout seul chez
 * l'utilisateur, hors de tout confinement : à l'ouverture de l'éditeur, à l'entrée dans le dossier,
 * à un commit… Une écriture y est toujours soumise à l'utilisateur, même pour un outil autorisé.
 */
export const AUTO_EXECUTED_PATHS: readonly string[] = [
  ".envrc",
  ".vscode",
  ".idea",
  ".husky",
  ".devcontainer",
];

/** Dossier `.git` : ses hooks exécuteraient du code hors du dossier de travail. */
const GIT_DIRNAME = ".git";

/** Vrai si le segment désigne un fichier ou dossier auto-exécuté (à n'importe quelle profondeur). */
export function isAutoExecutedSegment(segment: string): boolean {
  return AUTO_EXECUTED_PATHS.includes(segment);
}

/** Vrai si le segment est le dossier `.git`. */
export function isGitSegment(segment: string): boolean {
  return segment === GIT_DIRNAME;
}
