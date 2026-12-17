import path from "node:path";
import { isSkillName } from "@open-space/shared/domain";
import { isInside } from "../domain/workspace/path-segments";
import {
  type DiscoveredSkill,
  judgeSkillFolder,
  MAX_DISCOVERED_SKILLS,
  skillSearchDirectories,
} from "../domain/workspace/skill-discovery";
import type { WorkspaceSkillReader } from "./ports/workspace-skill-reader";

/**
 * Découvre les skills d'une tâche (#209) : `.claude/skills/<nom>/SKILL.md` du dossier de la tâche et
 * de ses parents jusqu'à la racine de l'espace de travail incluse, jamais au-delà. Tout est jugé sur
 * les chemins réels : un lien symbolique qui sort de la racine n'est jamais suivi. Doublon : la skill
 * la plus proche du dossier de la tâche l'emporte.
 */
export class DiscoverWorkspaceSkills {
  constructor(private readonly reader: WorkspaceSkillReader) {}

  execute(cwd: string, workspaceRoot: string): DiscoveredSkill[] {
    const root = this.reader.realPath(workspaceRoot);
    const realCwd = this.reader.realPath(cwd);
    if (root === null || realCwd === null) return [];
    const found = new Map<string, DiscoveredSkill>();
    for (const directory of skillSearchDirectories(realCwd, root, path.sep)) {
      const skillsDirectory = this.reader.realPath(path.join(directory, ".claude", "skills"));
      // `.claude/skills` lui-même ne doit pas être un lien qui sort de la racine.
      if (skillsDirectory === null || !isInside(root, skillsDirectory, path.sep)) continue;
      for (const name of this.reader.listFolders(skillsDirectory) ?? []) {
        if (found.has(name) || !isSkillName(name)) continue;
        const judgement = judgeSkillFolder(
          name,
          this.reader.inspect(path.join(skillsDirectory, name), root),
          root,
          path.sep,
        );
        if (!judgement.ok) continue;
        found.set(name, judgement.skill);
        if (found.size >= MAX_DISCOVERED_SKILLS) return [...found.values()];
      }
    }
    return [...found.values()];
  }
}
