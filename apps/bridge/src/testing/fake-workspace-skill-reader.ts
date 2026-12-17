import type { WorkspaceSkillReader } from "../application/ports/workspace-skill-reader";
import type { SkillFolderFacts } from "../domain/workspace/skill-discovery";

/**
 * Faux accès disque aux skills (#209), écrit à la main : les dossiers `.claude/skills/<nom>` et les
 * faits que l'adapter relèverait. Les chemins réels (`realPath`) sont ceux déclarés ; un lien est
 * simulé par `link(chemin, cible)`.
 */
export class FakeWorkspaceSkillReader implements WorkspaceSkillReader {
  private readonly dirs = new Set<string>(["/"]);
  private readonly links = new Map<string, string>();
  private readonly folders = new Map<string, string[]>();
  private readonly facts = new Map<string, SkillFolderFacts>();
  /** Dossiers de skill inspectés, dans l'ordre. */
  readonly inspected: string[] = [];

  addDir(path: string): this {
    let current = "";
    for (const part of path.split("/").filter(Boolean)) {
      current += `/${part}`;
      this.dirs.add(current);
    }
    return this;
  }

  /** Lien symbolique `path` → `target` (déjà réel). */
  link(path: string, target: string): this {
    this.links.set(path, target);
    return this;
  }

  /**
   * Skill `<directory>/.claude/skills/<name>` : SKILL.md ordinaire, valide, sauf `over`.
   * `folderName` : nom du dossier si différent de `name`.
   */
  addSkill(directory: string, name: string, over: Partial<SkillFolderFacts> = {}): this {
    const skillsDir = `${directory === "/" ? "" : directory}/.claude/skills`;
    this.addDir(skillsDir);
    this.folders.set(skillsDir, [...(this.folders.get(skillsDir) ?? []), name]);
    const folder = `${skillsDir}/${name}`;
    this.dirs.add(folder);
    this.facts.set(folder, {
      realPath: folder,
      skillFile: "regular",
      skillFileBytes: 50,
      skillText: `---\nname: ${name}\n---\ncorps`,
      folder: { files: 1, bytes: 50, escapes: false },
      ...over,
    });
    return this;
  }

  realPath(path: string): string | null {
    const link = this.links.get(path);
    if (link !== undefined) return link;
    return this.dirs.has(path) ? path : null;
  }

  listFolders(skillsDirectory: string): string[] | null {
    return this.folders.get(skillsDirectory) ?? null;
  }

  inspect(folder: string): SkillFolderFacts {
    this.inspected.push(folder);
    return (
      this.facts.get(folder) ?? {
        realPath: null,
        skillFile: "missing",
        skillFileBytes: 0,
        skillText: null,
        folder: { files: 0, bytes: 0, escapes: false },
      }
    );
  }
}
