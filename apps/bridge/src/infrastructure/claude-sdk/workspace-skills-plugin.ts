import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sameFileIdentity } from "../fs/same-file-identity";
import { WORKSPACE_SKILLS_PLUGIN_NAME } from "@open-space/shared/domain";
import type { LaunchSkill } from "../../application/ports/agent-session-launcher";
import { errorMessage } from "../../domain/errors";
import { isInside } from "../../domain/workspace/path-segments";
import { rewriteSkillText } from "../../domain/workspace/skill-content";
import {
  MAX_SKILL_FILE_BYTES,
  MAX_SKILL_FOLDER_BYTES,
  MAX_SKILL_FOLDER_DEPTH,
  MAX_SKILL_FOLDER_DIRECTORIES,
  MAX_SKILL_FOLDER_FILES,
} from "../../domain/workspace/skill-discovery";

/**
 * Préfixe des dossiers temporaires du bridge. Le dossier d'une session s'appelle
 * `open-space-skills-<pid>-XXXXXX` (6 caractères aléatoires de `mkdtemp`) : le pid permet de ne
 * purger que les dossiers d'un bridge qui n'existe plus.
 */
export const SKILL_PLUGIN_PREFIX = "open-space-skills-";
const ORPHAN_NAME = new RegExp(`^${SKILL_PLUGIN_PREFIX}(\\d+)-[A-Za-z0-9]{6}$`);

/** Plugin local synthétique d'une session : dossier temporaire privé, à supprimer à la fin. */
export interface WorkspaceSkillsPlugin {
  path: string;
  /** Noms des skills effectivement copiées (les autres ont été ignorées et signalées). */
  copied: string[];
  dispose(): void;
}

/**
 * Construit le plugin `open-space-workspace` (#209) : `.claude-plugin/plugin.json` et
 * `skills/<nom>/` en COPIE (le moteur ignore les liens symboliques). Dossier créé par `mkdtemp`
 * (0700). La copie RECONTRÔLE tout, confinée au dossier réel de la skill (la découverte a pu être
 * trompée depuis : lien substitué) : `lstat` de chaque élément, ouverture `O_NOFOLLOW`, `fstat` du
 * même inode que `lstat`, chemin réel sous la racine, bornes appliquées pendant la copie. `SKILL.md`
 * est réécrit (en-tête name/description, commandes de chargement neutralisées). Une skill dont la
 * copie échoue est retirée du plugin et signalée par `onSkipped`, sans faire échouer la session.
 */
export function createWorkspaceSkillsPlugin(
  skills: readonly LaunchSkill[],
  onSkipped: (name: string, reason: string) => void = () => {},
  parentDirectory: string = os.tmpdir(),
): WorkspaceSkillsPlugin {
  const root = fs.mkdtempSync(path.join(parentDirectory, `${SKILL_PLUGIN_PREFIX}${process.pid}-`));
  const dispose = () => fs.rmSync(root, { recursive: true, force: true });
  const copied: string[] = [];
  try {
    fs.mkdirSync(path.join(root, ".claude-plugin"));
    fs.writeFileSync(
      path.join(root, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: WORKSPACE_SKILLS_PLUGIN_NAME }),
    );
    for (const skill of skills) {
      const destination = path.join(root, "skills", skill.name);
      try {
        copySkill(skill, destination);
        copied.push(skill.name);
      } catch (err) {
        fs.rmSync(destination, { recursive: true, force: true });
        onSkipped(skill.name, errorMessage(err));
      }
    }
  } catch (err) {
    dispose();
    throw err;
  }
  return { path: root, copied, dispose };
}

/** Compteurs partagés par toute la copie d'une skill. */
interface Budget {
  files: number;
  bytes: number;
  directories: number;
}

function copySkill(skill: LaunchSkill, destination: string): void {
  // Le dossier doit toujours être lui-même son chemin réel (ni lien, ni substitution).
  const realRoot = fs.realpathSync(skill.directory);
  if (realRoot !== skill.directory || !fs.lstatSync(realRoot).isDirectory()) {
    throw new Error("le dossier de la skill a changé depuis la découverte");
  }
  const budget: Budget = { files: 0, bytes: 0, directories: 0 };
  copyDirectory(realRoot, realRoot, destination, 0, budget, skill.name);
  if (!fs.existsSync(path.join(destination, "SKILL.md"))) {
    throw new Error("SKILL.md absent ou non ordinaire");
  }
}

function copyDirectory(
  root: string,
  source: string,
  destination: string,
  depth: number,
  budget: Budget,
  skillName: string,
): void {
  if (depth > MAX_SKILL_FOLDER_DEPTH) throw new Error("dossier trop profond");
  const identity = fs.lstatSync(source);
  // Le dossier doit rester le même (inode) tant qu'on y lit : sinon, il a été substitué.
  const assertUnchanged = () => {
    const now = fs.lstatSync(source);
    if (now.ino !== identity.ino || now.dev !== identity.dev || !now.isDirectory()) {
      throw new Error(`dossier substitué : ${source}`);
    }
  };
  if (fs.realpathSync(source) !== source) throw new Error(`chemin substitué : ${source}`);
  fs.mkdirSync(destination, { recursive: true });
  for (const name of fs.readdirSync(source).sort()) {
    const from = path.join(source, name);
    const to = path.join(destination, name);
    const stat = fs.lstatSync(from);
    // Liens et fichiers spéciaux : jamais copiés.
    if (stat.isDirectory()) {
      budget.directories += 1;
      if (budget.directories > MAX_SKILL_FOLDER_DIRECTORIES) throw new Error("trop de dossiers");
      copyDirectory(root, from, to, depth + 1, budget, skillName);
    } else if (stat.isFile()) {
      const isSkillFile = depth === 0 && name === "SKILL.md";
      const content = readRegularFile(root, from, stat, isSkillFile, budget);
      assertUnchanged();
      fs.writeFileSync(
        to,
        isSkillFile ? rewriteSkillText(content.toString("utf8"), skillName) : content,
        {
          mode: 0o600,
        },
      );
    }
  }
  assertUnchanged();
}

/** Lit un fichier ordinaire sans suivre de lien : `O_NOFOLLOW`, même inode que `lstat`, sous la racine. */
function readRegularFile(
  root: string,
  file: string,
  linkStat: fs.Stats,
  isSkillFile: boolean,
  budget: Budget,
): Buffer {
  const limit = isSkillFile ? MAX_SKILL_FILE_BYTES : MAX_SKILL_FOLDER_BYTES;
  budget.files += 1;
  if (budget.files > MAX_SKILL_FOLDER_FILES) throw new Error("trop de fichiers");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || !sameFileIdentity(stat, linkStat)) {
      throw new Error(`fichier substitué : ${file}`);
    }
    const real = fs.realpathSync(file);
    if (real !== file || !isInside(root, real, path.sep)) {
      throw new Error(`fichier hors de la skill : ${file}`);
    }
    // Lecture bornée : le fichier a pu grossir depuis `lstat`.
    const room = Math.min(limit, MAX_SKILL_FOLDER_BYTES - budget.bytes);
    const buffer = Buffer.alloc(room + 1);
    let length = 0;
    while (length < buffer.length) {
      const n = fs.readSync(fd, buffer, length, buffer.length - length, null);
      if (n === 0) break;
      length += n;
    }
    if (length > room) throw new Error(`fichier trop gros : ${file}`);
    budget.bytes += length;
    return buffer.subarray(0, length);
  } finally {
    fs.closeSync(fd);
  }
}

/** Le processus existe-t-il ? `EPERM` : il existe (autre utilisateur) ; seul `ESRCH` dit qu'il est mort. */
function processExists(pid: number, probe: (pid: number) => void): boolean {
  try {
    probe(pid);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/**
 * Supprime les dossiers temporaires `open-space-skills-<pid>-XXXXXX` laissés par un bridge interrompu :
 * dans `directory` (le dossier temporaire du système par défaut), nom exact, vrais dossiers (jamais
 * un lien) de l'utilisateur courant, et seulement si le processus `<pid>` n'existe plus (un autre
 * bridge actif garde les siens). Les anciens noms sans pid ne sont jamais touchés. Renvoie le nombre
 * supprimé ; jamais d'exception. `probe` (équivalent de `kill(pid, 0)`) est injectable pour les tests.
 */
export function purgeOrphanSkillPlugins(
  directory: string = os.tmpdir(),
  probe: (pid: number) => void = (pid) => void process.kill(pid, 0),
): number {
  let removed = 0;
  let names: string[];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return 0;
  }
  const uid = process.getuid?.();
  for (const name of names) {
    const pid = ORPHAN_NAME.exec(name)?.[1];
    if (pid === undefined || Number(pid) === process.pid || processExists(Number(pid), probe))
      continue;
    const full = path.join(directory, name);
    try {
      const stat = fs.lstatSync(full);
      if (!stat.isDirectory() || (uid !== undefined && stat.uid !== uid)) continue;
      fs.rmSync(full, { recursive: true, force: true });
      removed += 1;
    } catch {
      // Dossier impossible à supprimer : laissé tel quel.
    }
  }
  return removed;
}
