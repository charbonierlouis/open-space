import { lstatSync, mkdirSync, opendirSync, realpathSync, statSync, type Dirent } from "node:fs";
import path from "node:path";
import type { LinkTarget, ListedEntry } from "../../domain/workspace/project-listing";
import type { WorkspaceFileSystem } from "../../application/ports/workspace-file-system";

/** Adapter `node:fs` du port `WorkspaceFileSystem`. */
export class NodeWorkspaceFileSystem implements WorkspaceFileSystem {
  realPath(target: string): string | null {
    try {
      return realpathSync(target);
    } catch {
      return null;
    }
  }

  resolveTarget(cwd: string, target: string): string | null {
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

  isDirectory(target: string): boolean {
    try {
      return statSync(target).isDirectory();
    } catch {
      return false;
    }
  }

  ensureDirectory(target: string): void {
    mkdirSync(target, { recursive: true });
  }

  resolveLink(directory: string, name: string): LinkTarget {
    const full = path.join(directory, name);
    try {
      return { realPath: realpathSync(full), targetIsDirectory: statSync(full).isDirectory() };
    } catch {
      return { realPath: null, targetIsDirectory: false };
    }
  }

  listEntries(
    directory: string,
    limit: number,
  ): { entries: ListedEntry[]; complete: boolean } | null {
    let handle;
    try {
      handle = opendirSync(directory);
    } catch {
      return null;
    }
    try {
      const entries: ListedEntry[] = [];
      for (let next = handle.readSync(); next !== null; next = handle.readSync()) {
        if (entries.length >= limit) return { entries, complete: false };
        entries.push(describe(next));
      }
      return { entries, complete: true };
    } catch {
      return null;
    } finally {
      handle.closeSync();
    }
  }
}

/** Décrit une entrée sans résoudre les liens (voir `resolveLink`). */
function describe(dirent: Dirent): ListedEntry {
  const name = dirent.name;
  if (dirent.isDirectory()) return { kind: "directory", name };
  if (dirent.isSymbolicLink()) return { kind: "link", name };
  return { kind: "other", name };
}
