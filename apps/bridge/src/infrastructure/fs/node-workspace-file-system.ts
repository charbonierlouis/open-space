import { lstatSync, mkdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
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
}
