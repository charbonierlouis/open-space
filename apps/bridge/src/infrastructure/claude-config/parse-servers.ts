import type { ServerDeclaration } from "../../domain/tools/discovery/server-declaration";

// Lecture tolérante des déclarations de serveurs MCP (`mcpServers`), communes à `~/.claude.json`,
// `.mcp.json` et `claude_desktop_config.json`. Aucune erreur ne cite le contenu : un champ du mauvais
// type donne `malformed`, sans en garder la valeur.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Table de textes (`env`, `headers`) : les valeurs qui ne sont pas du texte sont écartées. */
function stringTable(value: Record<string, unknown>): Record<string, string> {
  const table: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") table[key] = entry;
  }
  return table;
}

function parseServer(name: string, raw: unknown): ServerDeclaration {
  if (!isRecord(raw)) return { name, malformed: true };
  const declaration: ServerDeclaration = { name };
  let malformed = false;
  const text = (key: string): string | undefined => {
    const value = raw[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value === "string") return value;
    malformed = true;
    return undefined;
  };
  const table = (key: string): Record<string, string> | undefined => {
    const value = raw[key];
    if (value === undefined || value === null) return undefined;
    if (isRecord(value)) return stringTable(value);
    malformed = true;
    return undefined;
  };
  const type = text("type");
  const command = text("command");
  const url = text("url");
  const env = table("env");
  const headers = table("headers");
  const args = raw.args;
  if (type !== undefined) declaration.type = type;
  if (command !== undefined) declaration.command = command;
  if (url !== undefined) declaration.url = url;
  if (Array.isArray(args)) {
    if (args.every((arg): arg is string => typeof arg === "string")) declaration.args = args;
    else malformed = true;
  } else if (args !== undefined && args !== null) {
    malformed = true;
  }
  if (env !== undefined) declaration.env = env;
  if (headers !== undefined) declaration.headers = headers;
  // `headersHelper` est une commande shell : sa valeur n'est jamais gardée, seule sa présence compte.
  if (raw.headersHelper !== undefined && raw.headersHelper !== null) {
    declaration.hasHeadersHelper = true;
  }
  if (malformed) declaration.malformed = true;
  return declaration;
}

/** Serveurs de `mcpServers` : `undefined` si la clé n'est pas une table ; absente : aucun serveur. */
export function parseServers(mcpServers: unknown): ServerDeclaration[] | undefined {
  if (mcpServers === undefined || mcpServers === null) return [];
  if (!isRecord(mcpServers)) return undefined;
  return Object.entries(mcpServers).map(([name, raw]) => parseServer(name, raw));
}
