import { isSkillName } from "@open-space/shared/domain";
import { isInside, pathSegments } from "./path-segments";

/** Au plus 64 skills découvertes pour une tâche (comme `MAX_SKILL_LEVELS`). */
export const MAX_DISCOVERED_SKILLS = 64;
/** `SKILL.md` : 256 Kio au plus. */
export const MAX_SKILL_FILE_BYTES = 256 * 1024;
/** Dossier d'une skill : 2 Mio et 100 fichiers au plus. */
export const MAX_SKILL_FOLDER_BYTES = 2 * 1024 * 1024;
export const MAX_SKILL_FOLDER_FILES = 100;
/** Sous-dossiers d'une skill : 50 au plus, sur 8 niveaux au plus. */
export const MAX_SKILL_FOLDER_DIRECTORIES = 50;
export const MAX_SKILL_FOLDER_DEPTH = 8;

/** Skill de l'espace de travail retenue : son nom et son dossier RÉEL (confiné à la racine). */
export interface DiscoveredSkill {
  name: string;
  directory: string;
}

/**
 * Faits relevés sur le disque par l'adapter pour un dossier `.claude/skills/<nom>` ; la décision
 * (`judgeSkillFolder`) est pure.
 */
export interface SkillFolderFacts {
  /** Chemin réel du dossier ; `null` s'il n'existe pas ou est illisible. */
  realPath: string | null;
  /** `SKILL.md` examiné SANS suivre de lien : fichier ordinaire, absent ou autre (lien, dossier…). */
  skillFile: "regular" | "missing" | "other";
  skillFileBytes: number;
  /** Contenu de `SKILL.md` (lu seulement s'il respecte la borne) ; `null` sinon. */
  skillText: string | null;
  /**
   * Parcours du dossier, arrêté dès qu'une borne est dépassée : fichiers et octets comptés, et
   * `escapes` si un élément a un chemin réel hors de la racine (lien symbolique sortant).
   */
  folder: { files: number; bytes: number; escapes: boolean };
}

export type SkillRejection =
  "invalid_name" | "not_regular_file" | "outside_root" | "too_large" | "name_mismatch";

export type SkillJudgement =
  { ok: true; skill: DiscoveredSkill } | { ok: false; reason: SkillRejection };

/**
 * Dossiers où chercher `.claude/skills` : du dossier de la tâche (chemin réel) jusqu'à la racine de
 * l'espace de travail (réelle) INCLUSE, le plus proche d'abord. Jamais au-delà ; vide si la tâche
 * n'est pas dans la racine.
 */
export function skillSearchDirectories(cwd: string, root: string, separator = "/"): string[] {
  if (!isInside(root, cwd, separator)) return [];
  const rootDepth = pathSegments(root, separator).length;
  const segments = pathSegments(cwd, separator);
  const directories: string[] = [];
  for (let depth = segments.length; depth >= rootDepth; depth -= 1) {
    directories.push(separator + segments.slice(0, depth).join(separator));
  }
  return directories;
}

/**
 * Champ `name` de l'en-tête (`---` … `---`) de `SKILL.md`, sans guillemets ; `undefined` sans
 * en-tête ou sans ce champ (le nom du dossier fait alors foi).
 */
export function skillFrontmatterName(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return undefined;
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return undefined;
    const match = /^name:\s*(.*?)\s*$/.exec(line);
    if (match) return match[1]!.replace(/^(["'])(.*)\1$/, "$2");
  }
  return undefined;
}

/** Une skill est retenue ou ignorée (jamais d'erreur : une skill douteuse n'est simplement pas chargée). */
export function judgeSkillFolder(
  folderName: string,
  facts: SkillFolderFacts,
  root: string,
  separator = "/",
): SkillJudgement {
  const reject = (reason: SkillRejection): SkillJudgement => ({ ok: false, reason });
  if (!isSkillName(folderName)) return reject("invalid_name");
  if (facts.realPath === null || !isInside(root, facts.realPath, separator)) {
    return reject("outside_root");
  }
  if (facts.folder.escapes) return reject("outside_root");
  if (facts.skillFile !== "regular") return reject("not_regular_file");
  if (
    facts.skillFileBytes > MAX_SKILL_FILE_BYTES ||
    facts.folder.files > MAX_SKILL_FOLDER_FILES ||
    facts.folder.bytes > MAX_SKILL_FOLDER_BYTES
  ) {
    return reject("too_large");
  }
  const declared = facts.skillText === null ? undefined : skillFrontmatterName(facts.skillText);
  if (declared !== undefined && declared !== folderName) return reject("name_mismatch");
  return { ok: true, skill: { name: folderName, directory: facts.realPath } };
}
