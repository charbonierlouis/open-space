import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
  statSync,
  type Dirent,
} from "node:fs";
import path from "node:path";
import type { LinkTarget, ListedEntry } from "../../domain/workspace/project-listing";
import type {
  FileReadResult,
  FileStat,
  WorkspaceFileSystem,
} from "../../application/ports/workspace-file-system";

/** Erreurs qui signifient « ce chemin ne désigne rien » (le reste : accès refusé, entrée/sortie). */
const ABSENT_CODES = new Set(["ENOENT", "ENOTDIR", "ERR_INVALID_ARG_VALUE"]);

const isAbsentError = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  ABSENT_CODES.has((err as { code?: string }).code ?? "");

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

  stat(target: string): FileStat | null {
    try {
      const stats = statSync(target);
      const kind = stats.isFile() ? "file" : stats.isDirectory() ? "directory" : "other";
      return { kind, size: stats.size };
    } catch {
      return null;
    }
  }

  readFile(target: string, maxBytes: number): FileReadResult {
    let before;
    try {
      before = lstatSync(target);
    } catch (err) {
      return { ok: false, reason: isAbsentError(err) ? "not_found" : "unreadable" };
    }
    // Chemin réel exigé : un lien final (posé après la résolution) n'est jamais suivi.
    if (before.isSymbolicLink()) return { ok: false, reason: "unreadable" };
    // Avant l'ouverture : ouvrir un tube nommé bloquerait le bridge.
    if (!before.isFile()) return { ok: false, reason: "not_a_file" };
    let fd: number;
    try {
      fd = openSync(
        target,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK,
      );
    } catch {
      return { ok: false, reason: "unreadable" };
    }
    try {
      const opened = fstatSync(fd);
      // Le descripteur ouvert doit être le fichier examiné (pas remplacé entre-temps).
      if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) {
        return { ok: false, reason: "unreadable" };
      }
      if (opened.size > maxBytes) return { ok: false, reason: "too_large", size: opened.size };
      const bytes = Buffer.alloc(opened.size);
      let filled = 0;
      while (filled < bytes.length) {
        const count = readSync(fd, bytes, filled, bytes.length - filled, filled);
        if (count === 0) break;
        filled += count;
      }
      return { ok: true, bytes: filled === bytes.length ? bytes : bytes.subarray(0, filled) };
    } catch {
      return { ok: false, reason: "unreadable" };
    } finally {
      closeSync(fd);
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
