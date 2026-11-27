import { MAX_SCANNED_ENTRIES, selectProjects } from "../domain/workspace/project-listing";
import type { Logger } from "./ports/logger";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/** Liste des projets : noms des sous-dossiers directs de la racine des espaces de travail. */
export interface ProjectList {
  names: string[];
  truncated: boolean;
}

/**
 * Liste les projets de la racine. Lecture seule : ne crée rien. Racine absente ou illisible : liste
 * vide, avec la cause notée dans le terminal (le formulaire retombe sur la saisie libre).
 */
export class ListProjects {
  constructor(
    private readonly fs: WorkspaceFileSystem,
    private readonly workspaceRoot: string,
    private readonly logger: Logger,
  ) {}

  execute(): ProjectList {
    const root = this.fs.realPath(this.workspaceRoot);
    const listing = root === null ? null : this.fs.listEntries(root, MAX_SCANNED_ENTRIES);
    if (root === null || listing === null) {
      this.logger.info(
        `Liste des projets : racine ${this.workspaceRoot} absente ou illisible, liste vide.`,
      );
      return { names: [], truncated: false };
    }
    // Chemins réels, donc normalisés : un chemin Windows n'utilise que des antislashs.
    const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
    return selectProjects(root, listing.entries, listing.complete, separator);
  }
}
