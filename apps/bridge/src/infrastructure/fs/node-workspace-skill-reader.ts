import fs from "node:fs";
import path from "node:path";
import type { WorkspaceSkillReader } from "../../application/ports/workspace-skill-reader";
import { isInside } from "../../domain/workspace/path-segments";
import {
  MAX_SKILL_FILE_BYTES,
  MAX_SKILL_FOLDER_DEPTH,
  MAX_SKILL_FOLDER_DIRECTORIES,
  MAX_SKILL_FOLDER_BYTES,
  MAX_SKILL_FOLDER_FILES,
  type SkillFolderFacts,
} from "../../domain/workspace/skill-discovery";

/** Entrées examinées dans un `.claude/skills` : au-delà, le reste est ignoré. */
const MAX_LISTED_FOLDERS = 1_000;

/** Adapter `node:fs` du port `WorkspaceSkillReader` : lecture seule, jamais de lien suivi sans contrôle. */
export class NodeWorkspaceSkillReader implements WorkspaceSkillReader {
  realPath(target: string): string | null {
    try {
      return fs.realpathSync(target);
    } catch {
      return null;
    }
  }

  listFolders(skillsDirectory: string): string[] | null {
    try {
      return fs.readdirSync(skillsDirectory).sort().slice(0, MAX_LISTED_FOLDERS);
    } catch {
      return null;
    }
  }

  inspect(folder: string, root: string): SkillFolderFacts {
    const realPath = this.realPath(folder);
    const none: SkillFolderFacts = {
      realPath,
      skillFile: "missing",
      skillFileBytes: 0,
      skillText: null,
      folder: { files: 0, bytes: 0, escapes: false },
    };
    // Dossier hors de la racine : jugé tel quel (refusé), jamais parcouru.
    if (realPath === null || !isInside(root, realPath, path.sep)) return none;
    return { ...none, ...readSkillFile(realPath), folder: walk(realPath, root) };
  }
}

/** `SKILL.md` examiné par `lstat` (un lien n'est jamais un fichier ordinaire), lu si assez petit. */
function readSkillFile(
  directory: string,
): Pick<SkillFolderFacts, "skillFile" | "skillFileBytes" | "skillText"> {
  const file = path.join(directory, "SKILL.md");
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch {
    return { skillFile: "missing", skillFileBytes: 0, skillText: null };
  }
  if (!stat.isFile()) return { skillFile: "other", skillFileBytes: 0, skillText: null };
  if (stat.size > MAX_SKILL_FILE_BYTES) {
    return { skillFile: "regular", skillFileBytes: stat.size, skillText: null };
  }
  try {
    return {
      skillFile: "regular",
      skillFileBytes: stat.size,
      skillText: fs.readFileSync(file, "utf8"),
    };
  } catch {
    return { skillFile: "other", skillFileBytes: 0, skillText: null };
  }
}

/**
 * Parcourt le dossier de la skill (réel) : compte fichiers et octets, s'arrête dès qu'une borne est
 * dépassée. Un lien symbolique dont la cible réelle sort de la racine est signalé (`escapes`) ;
 * un lien intérieur n'est pas compté (la copie ne suit aucun lien).
 */
function walk(directory: string, root: string): SkillFolderFacts["folder"] {
  const result = { files: 0, bytes: 0, escapes: false };
  let directories = 0;
  const visit = (current: string, depth: number): void => {
    // Trop de dossiers ou trop profond : compté comme trop gros (la skill est ignorée).
    if (depth > MAX_SKILL_FOLDER_DEPTH || directories > MAX_SKILL_FOLDER_DIRECTORIES) {
      result.files = MAX_SKILL_FOLDER_FILES + 1;
      return;
    }
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (result.escapes || overBound(result)) return;
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        const target = realOrNull(full);
        if (target !== null && !isInside(root, target, path.sep)) result.escapes = true;
      } else if (entry.isDirectory()) {
        directories += 1;
        visit(full, depth + 1);
      } else if (entry.isFile()) {
        result.files += 1;
        result.bytes += fs.lstatSync(full).size;
      }
    }
  };
  try {
    visit(directory, 0);
  } catch {
    // Dossier illisible : compté comme trop gros, donc ignoré.
    result.files = MAX_SKILL_FOLDER_FILES + 1;
  }
  return result;
}

const overBound = (r: { files: number; bytes: number }) =>
  r.files > MAX_SKILL_FOLDER_FILES || r.bytes > MAX_SKILL_FOLDER_BYTES;

function realOrNull(target: string): string | null {
  try {
    return fs.realpathSync(target);
  } catch {
    return null;
  }
}
