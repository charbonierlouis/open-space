import {
  isListableName,
  MAX_SCANNED_ENTRIES,
  selectProjects,
  type DirectoryEntry,
} from "../domain/workspace/project-listing";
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
    // Les liens ne sont résolus (coût disque) qu'après le filtre de nom : un nom exclu ne l'est jamais.
    const entries: DirectoryEntry[] = listing.entries.map((entry) => {
      if (entry.kind !== "link") return { kind: entry.kind, name: entry.name };
      if (!isListableName(entry.name)) return { kind: "other", name: entry.name };
      return { kind: "link", name: entry.name, ...this.fs.resolveLink(root, entry.name) };
    });
    return selectProjects(root, entries, listing.complete, separator);
  }
}
