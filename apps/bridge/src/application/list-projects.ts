import path from "node:path";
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

/** Projet connu du bridge : son nom (ce qui est envoyé au site) et son dossier (jamais envoyé). */
export interface ProjectDirectory {
  name: string;
  directory: string;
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
    const { root, selection } = this.select();
    return root === null ? { names: [], truncated: false } : selection;
  }

  /**
   * Mêmes projets que `execute`, avec leur dossier : sert à lire le `.mcp.json` de chaque projet connu
   * (découverte des outils, #148). Les dossiers ne quittent jamais le bridge.
   */
  listDirectories(): { projects: ProjectDirectory[]; truncated: boolean } {
    const { root, selection } = this.select();
    if (root === null) return { projects: [], truncated: false };
    return {
      projects: selection.names.map((name) => ({ name, directory: path.join(root, name) })),
      truncated: selection.truncated,
    };
  }

  private select(): { root: string | null; selection: ProjectList } {
    const root = this.fs.realPath(this.workspaceRoot);
    const listing = root === null ? null : this.fs.listEntries(root, MAX_SCANNED_ENTRIES);
    if (root === null || listing === null) {
      this.logger.info(
        `Liste des projets : racine ${this.workspaceRoot} absente ou illisible, liste vide.`,
      );
      return { root: null, selection: { names: [], truncated: false } };
    }
    // Chemins réels, donc normalisés : un chemin Windows n'utilise que des antislashs.
    const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
    // Les liens ne sont résolus (coût disque) qu'après le filtre de nom : un nom exclu ne l'est jamais.
    const entries: DirectoryEntry[] = listing.entries.map((entry) => {
      if (entry.kind !== "link") return { kind: entry.kind, name: entry.name };
      if (!isListableName(entry.name)) return { kind: "other", name: entry.name };
      return { kind: "link", name: entry.name, ...this.fs.resolveLink(root, entry.name) };
    });
    return { root, selection: selectProjects(root, entries, listing.complete, separator) };
  }
}
