import path from "node:path";
import { isInside, pathSegments } from "../domain/workspace/path-segments";
import { isSensitivePath } from "../domain/workspace/sensitive-paths";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/** Raisons de refus de l'accès à un fichier du projet (sous-ensemble de `DeliverableAccessFailure`). */
export type ProjectFileDenial = "not_found" | "outside_project" | "sensitive" | "not_a_file";

export type ProjectFileResult =
  /** `real` : chemin réel du fichier ; `size` : sa taille. */
  { ok: true; real: string; size: number } | { ok: false; reason: ProjectFileDenial };

/**
 * Désigne un fichier régulier du projet par son chemin relatif (`segments`, déjà validés par
 * `parseProjectFilePath`) et vérifie dans l'ordre : chemin demandé non sensible (avant tout accès au
 * disque, pas d'oracle d'existence), existence, chemin réel STRICTEMENT dans le projet (liens
 * suivis), chemin réel non sensible, fichier régulier. Aucune raison ne contient de chemin.
 * `projectDirectory` : dossier de travail déjà résolu.
 */
export function resolveProjectFile(
  fs: WorkspaceFileSystem,
  projectDirectory: string,
  segments: readonly string[],
): ProjectFileResult {
  if (isSensitivePath(segments)) return { ok: false, reason: "sensitive" };
  const root = fs.realPath(projectDirectory);
  if (root === null) return { ok: false, reason: "not_found" };
  const real = fs.realPath(path.join(root, ...segments));
  if (real === null) return { ok: false, reason: "not_found" };
  if (real === root || !isInside(root, real, path.sep)) {
    return { ok: false, reason: "outside_project" };
  }
  // Un projet situé dans un dossier sensible (`repo/.git`, `x/.aws`) l'est aussi, avec tout son contenu.
  if (isSensitivePath(pathSegments(root, path.sep))) return { ok: false, reason: "sensitive" };
  if (isSensitivePath(pathSegments(path.relative(root, real), path.sep))) {
    return { ok: false, reason: "sensitive" };
  }
  const stat = fs.stat(real);
  if (stat === null) return { ok: false, reason: "not_found" };
  if (stat.kind !== "file") return { ok: false, reason: "not_a_file" };
  return { ok: true, real, size: stat.size };
}

/** Cible située dans le projet : son chemin réel et son chemin relatif (séparateur `/`). */
export interface ProjectLocation {
  real: string;
  relative: string;
}

/**
 * Situe une cible quelconque : absolue ou relative au dossier de travail, existante ou non. Le
 * chemin réel (liens suivis) doit être strictement dans le projet, sinon `null`.
 */
export function locateInProject(
  fs: WorkspaceFileSystem,
  projectDirectory: string,
  target: string,
): ProjectLocation | null {
  const root = fs.realPath(projectDirectory);
  const real = fs.resolveTarget(projectDirectory, target);
  if (root === null || real === null) return null;
  if (real === root || !isInside(root, real, path.sep)) return null;
  return { real, relative: pathSegments(path.relative(root, real), path.sep).join("/") };
}
