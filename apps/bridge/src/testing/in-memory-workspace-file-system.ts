import path from "node:path";
import type { LinkTarget, ListedEntry } from "../domain/workspace/project-listing";
import type { WorkspaceFileSystem } from "../application/ports/workspace-file-system";

/**
 * Faux système de fichiers en mémoire (chemins POSIX absolus) : dossiers, fichiers et liens
 * symboliques, y compris pendants. Double écrit à la main du port `WorkspaceFileSystem`.
 */
export class InMemoryWorkspaceFileSystem implements WorkspaceFileSystem {
  private readonly dirs = new Set<string>(["/"]);
  private readonly files = new Set<string>();
  private readonly links = new Map<string, string>();
  readonly created: string[] = [];

  addDir(p: string): this {
    let current = "";
    for (const part of p.split("/").filter(Boolean)) {
      current += `/${part}`;
      this.dirs.add(current);
    }
    return this;
  }

  addFile(p: string): this {
    this.addDir(path.posix.dirname(p));
    this.files.add(p);
    return this;
  }

  /** Lien symbolique `p` → `target` (la cible peut ne pas exister : lien pendant). */
  addLink(p: string, target: string): this {
    this.addDir(path.posix.dirname(p));
    this.links.set(p, target);
    return this;
  }

  private exists(p: string): boolean {
    return this.dirs.has(p) || this.files.has(p) || this.links.has(p);
  }

  realPath(p: string, depth = 0): string | null {
    let current = "";
    for (const part of path.posix.normalize(p).split("/").filter(Boolean)) {
      current += `/${part}`;
      const link = this.links.get(current);
      if (link !== undefined) {
        if (depth > 20) return null;
        const resolved = this.realPath(
          path.posix.resolve(path.posix.dirname(current), link),
          depth + 1,
        );
        if (resolved === null) return null;
        current = resolved === "/" ? "" : resolved;
      } else if (!this.dirs.has(current) && !this.files.has(current)) {
        return null;
      }
    }
    return current === "" ? "/" : current;
  }

  resolveTarget(cwd: string, target: string): string | null {
    if (target.includes("\0")) return null;
    let current = path.posix.resolve(cwd, target);
    const rest: string[] = [];
    for (;;) {
      const real = this.realPath(current);
      if (real !== null) return path.posix.join(real, ...rest.reverse());
      if (this.exists(current)) return null; // lien pendant
      const parent = path.posix.dirname(current);
      if (parent === current) return null;
      rest.push(path.posix.basename(current));
      current = parent;
    }
  }

  isDirectory(p: string): boolean {
    const real = this.realPath(p);
    return real !== null && this.dirs.has(real);
  }

  ensureDirectory(p: string): void {
    this.created.push(p);
    this.addDir(p);
  }

  resolveLink(directory: string, name: string): LinkTarget {
    const realPath = this.realPath(path.posix.join(directory, name));
    return { realPath, targetIsDirectory: realPath !== null && this.dirs.has(realPath) };
  }

  listEntries(p: string, limit: number): { entries: ListedEntry[]; complete: boolean } | null {
    if (!this.dirs.has(p)) return null;
    const children: ListedEntry[] = [];
    for (const child of [...this.dirs, ...this.files, ...this.links.keys()]) {
      if (child === p || path.posix.dirname(child) !== p) continue;
      const name = path.posix.basename(child);
      if (this.links.has(child)) children.push({ kind: "link", name });
      else if (this.dirs.has(child)) children.push({ kind: "directory", name });
      else children.push({ kind: "other", name });
    }
    return { entries: children.slice(0, limit), complete: children.length <= limit };
  }
}
