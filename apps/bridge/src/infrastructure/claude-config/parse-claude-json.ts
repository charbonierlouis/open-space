import type { ClaudeJsonContent } from "../../application/ports/claude-config-reader";
import { isRecord, parseServers } from "./parse-servers";

/**
 * `~/.claude.json` : `mcpServers` pour l'utilisateur, `projects.<chemin>.mcpServers` pour chaque
 * projet. Le reste du fichier (compte, historique, caches) est ignoré. Les projets sans serveur sont
 * omis. `undefined` : forme inattendue (état `invalid`).
 */
export function parseClaudeJson(data: unknown): ClaudeJsonContent | undefined {
  if (!isRecord(data)) return undefined;
  const user = parseServers(data.mcpServers);
  if (user === undefined) return undefined;
  const { projects } = data;
  if (projects !== undefined && projects !== null && !isRecord(projects)) return undefined;
  const found: ClaudeJsonContent["projects"] = [];
  for (const [projectPath, project] of Object.entries(projects ?? {})) {
    if (!isRecord(project)) continue;
    const servers = parseServers(project.mcpServers);
    if (servers !== undefined && servers.length > 0) found.push({ path: projectPath, servers });
  }
  return { user, projects: found };
}
