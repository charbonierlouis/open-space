import type { ServerDeclaration } from "../../domain/tools/discovery/server-declaration";
import { isRecord, parseServers } from "./parse-servers";

/**
 * `.mcp.json` d'un projet et `claude_desktop_config.json` : `{ "mcpServers": { … } }`, le reste est
 * ignoré. Sans clé `mcpServers` : aucun serveur. `undefined` : forme inattendue (état `invalid`).
 */
export function parseMcpServersFile(data: unknown): ServerDeclaration[] | undefined {
  if (!isRecord(data)) return undefined;
  return parseServers(data.mcpServers);
}
