import path from "node:path";
import { MAX_DELIVERABLE_PATH_LENGTH } from "@open-space/shared/domain";
import type { AgentSession, DeliverableDeclaration } from "../domain/sessions/agent-session";
import { parseProjectFilePath } from "../domain/workspace/project-file-path";
import { pathSegments } from "../domain/workspace/path-segments";
import { isSensitivePath } from "../domain/workspace/sensitive-paths";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveProjectFile, locateInProject } from "./resolve-project-file";

const refuse = (message: string): DeliverableDeclaration => ({ accepted: false, message });

const SENSITIVE =
  "Ce fichier est protégé (secrets, clés, dépôt git) : il ne peut pas être un livrable.";
/** Message unique après accès au disque : absent, hors projet, protégé ou non régulier (pas d'oracle). */
const UNAVAILABLE =
  "Ce fichier ne peut pas être un livrable : il doit être un fichier régulier du dossier de travail, non protégé.";
const OUTSIDE = UNAVAILABLE;

/**
 * Outil `declare_deliverable` : l'agent met en avant un fichier livré. L'entrée est NON fiable,
 * validée tout de suite : fichier régulier existant, dans le projet, non sensible. Un refus est un
 * message à l'agent, qui ne reprend jamais le chemin demandé.
 */
export class DeclareDeliverable {
  constructor(private readonly fs: WorkspaceFileSystem) {}

  execute(session: AgentSession, input: unknown): DeliverableDeclaration {
    if (session.finished)
      return refuse("La session est terminée : le livrable n'est plus pris en compte.");
    const project = session.projectDirectory;
    if (project === undefined) return refuse(OUTSIDE);
    if (typeof input !== "object" || input === null)
      return refuse("Entrée invalide : « path » est requis.");
    const { path: requested, title } = input as Record<string, unknown>;
    if (typeof requested !== "string" || requested === "") {
      return refuse("Entrée invalide : « path » (chemin du fichier) est requis.");
    }
    if (title !== undefined && typeof title !== "string") {
      return refuse("Entrée invalide : « title » doit être du texte.");
    }
    // Garde-fou de taille avant tout travail (un chemin absolu peut être plus long qu'un relatif).
    if (requested.length > MAX_DELIVERABLE_PATH_LENGTH * 4) return refuse(OUTSIDE);
    const normalized = requested.normalize("NFC");
    if (normalized.includes("\0") || pathSegments(normalized, "/").includes("..")) {
      return refuse("Chemin invalide : ni « .. » ni octet nul.");
    }
    if (path.isAbsolute(normalized)) {
      if (pathSegments(normalized, "\\").includes(".."))
        return refuse("Chemin invalide : pas de « .. ».");
    } else if (!parseProjectFilePath(normalized).ok) {
      return refuse(
        "Chemin invalide : relatif au dossier de travail, séparateur « / », sans « .. ».",
      );
    } else if (isSensitivePath(normalized.split("/"))) {
      return refuse(SENSITIVE);
    }
    const location = locateInProject(this.fs, project, normalized);
    if (location === null) return refuse(OUTSIDE);
    const parsed = parseProjectFilePath(location.relative);
    if (!parsed.ok) return refuse("Chemin invalide pour un livrable.");
    const file = resolveProjectFile(this.fs, project, parsed.segments);
    if (!file.ok) {
      return refuse(UNAVAILABLE);
    }
    session.deliverables.declare(parsed.path, title);
    return { accepted: true };
  }
}
