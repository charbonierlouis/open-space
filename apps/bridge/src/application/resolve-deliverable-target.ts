import path from "node:path";
import { parseProjectFilePath } from "../domain/workspace/project-file-path";
import { isSensitivePath } from "../domain/workspace/sensitive-paths";
import { isInside, pathSegments } from "../domain/workspace/path-segments";
import type { DeliverableAccessFailureReason } from "../domain/workspace/events";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveProjectFile } from "./resolve-project-file";
import { resolveWorkingDirectory } from "./resolve-working-directory";

/** Livrable désigné par une commande de l'app (valeurs NON fiables). */
export interface DeliverableRequest {
  requestId: string;
  workingDirectory: string;
  path: string;
  /**
   * Mode de lecture (#153) : absent ou `raw`, octets du fichier ; `compiled`, composant React compilé ;
   * `invalid` : valeur inconnue ou verrou de version, refusée en `invalid_request`.
   */
  mode?: "raw" | "compiled" | "invalid";
}

export type DeliverableTarget =
  /** `real` : chemin réel du fichier, strictement dans le projet ; `size` : sa taille. */
  { ok: true; real: string; size: number } | { ok: false; reason: DeliverableAccessFailureReason };

/**
 * Désigne le fichier d'une commande `deliverable.read` / `deliverable.reveal`, dans l'ordre : forme
 * du chemin (avant tout accès au disque), dossier de travail confiné à la racine des espaces, puis
 * confinement au projet (chemin sensible, lien suivi, chemin réel sensible, fichier régulier).
 */
export function resolveDeliverableTarget(
  fs: WorkspaceFileSystem,
  workspaceRoot: string,
  request: DeliverableRequest,
): DeliverableTarget {
  const parsed = parseProjectFilePath(request.path);
  if (!parsed.ok || request.workingDirectory === "")
    return { ok: false, reason: "invalid_request" };
  // Dossier de travail demandé sensible (`repo/.git`) : refus avant tout accès au disque.
  if (isSensitivePath(pathSegments(request.workingDirectory.normalize("NFC"), "/")))
    return { ok: false, reason: "sensitive" };
  const project = resolveWorkingDirectory(fs, workspaceRoot, request.workingDirectory);
  if (!project.ok) return { ok: false, reason: projectDenial(fs, workspaceRoot, request) };
  const file = resolveProjectFile(fs, project.path, parsed.segments);
  return file.ok ? file : { ok: false, reason: file.reason };
}

/** Distingue un projet inexistant (dans la racine) d'un projet hors de la racine. */
function projectDenial(
  fs: WorkspaceFileSystem,
  workspaceRoot: string,
  request: DeliverableRequest,
): DeliverableAccessFailureReason {
  const root = fs.realPath(workspaceRoot);
  if (root === null || request.workingDirectory.includes("\0")) return "outside_project";
  const candidate = path.resolve(root, request.workingDirectory);
  const real = fs.realPath(candidate);
  if (real === null) return isInside(root, candidate, path.sep) ? "not_found" : "outside_project";
  return isInside(root, real, path.sep) ? "not_found" : "outside_project";
}
