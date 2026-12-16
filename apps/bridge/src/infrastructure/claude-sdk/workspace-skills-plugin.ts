import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WORKSPACE_SKILLS_PLUGIN_NAME } from "@open-space/shared/domain";
import type { LaunchSkill } from "../../application/ports/agent-session-launcher";

/** Plugin local synthétique d'une session : dossier temporaire privé, à supprimer à la fin. */
export interface WorkspaceSkillsPlugin {
  path: string;
  dispose(): void;
}

/**
 * Construit le plugin `open-space-workspace` (#209) : `.claude-plugin/plugin.json` et
 * `skills/<nom>/` en COPIE (le moteur ignore les liens symboliques). Dossier créé par `mkdtemp`
 * (accès réservé à l'utilisateur, 0700). Seuls les fichiers ordinaires sont copiés : aucun lien
 * n'est suivi, une skill ne peut donc pas embarquer un fichier extérieur. Échec de construction :
 * le dossier est supprimé avant de relancer l'erreur.
 */
export function createWorkspaceSkillsPlugin(skills: readonly LaunchSkill[]): WorkspaceSkillsPlugin {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "open-space-skills-"));
  const dispose = () => fs.rmSync(root, { recursive: true, force: true });
  try {
    fs.mkdirSync(path.join(root, ".claude-plugin"));
    fs.writeFileSync(
      path.join(root, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: WORKSPACE_SKILLS_PLUGIN_NAME }),
    );
    for (const skill of skills) {
      copyRegularFiles(skill.directory, path.join(root, "skills", skill.name));
    }
  } catch (err) {
    dispose();
    throw err;
  }
  return { path: root, dispose };
}

/** Copie récursive des seuls fichiers et dossiers ordinaires (liens symboliques et autres ignorés). */
function copyRegularFiles(source: string, destination: string): void {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) copyRegularFiles(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}
