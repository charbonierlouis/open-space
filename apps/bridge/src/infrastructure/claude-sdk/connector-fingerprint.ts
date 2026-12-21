import { createHash } from "node:crypto";

/** Ce que le bridge lit de la configuration d'un serveur MCP (`McpServerStatus.config` du SDK). */
export interface McpServerConfigShape {
  type?: string | undefined;
  command?: string | undefined;
  args?: readonly string[] | undefined;
  url?: string | undefined;
  /** Ignorés : variables d'environnement et en-têtes portent des secrets, jamais l'identité du serveur. */
  env?: unknown;
  headers?: unknown;
}

/**
 * Empreinte de la configuration d'un connecteur (#296) : SHA-256 de (transport, adresse ou
 * commande, arguments). Elle ne contient jamais l'adresse, la commande ni un argument en clair, et
 * ignore les variables d'environnement et les en-têtes : seul le « quoi » (le programme ou le
 * serveur joint) compte. `undefined` sans transport reconnaissable : le connecteur n'est alors
 * jamais autorisé automatiquement. L'adresse du proxy claude.ai est interne à Claude Code : elle
 * n'entre pas dans l'empreinte.
 */
export function connectorFingerprint(config: McpServerConfigShape | undefined): string | undefined {
  if (config === undefined) return undefined;
  const transport = config.type ?? (config.command === undefined ? undefined : "stdio");
  if (transport === undefined) return undefined;
  let target: unknown;
  if (transport === "stdio") {
    if (config.command === undefined) return undefined;
    target = [config.command, ...(config.args ?? [])];
  } else if (transport === "http" || transport === "sse") {
    if (config.url === undefined) return undefined;
    target = config.url;
  } else if (transport === "claudeai-proxy" || transport === "claudeai") {
    target = null;
  } else {
    return undefined;
  }
  return createHash("sha256")
    .update(JSON.stringify([transport === "claudeai" ? "claudeai-proxy" : transport, target]))
    .digest("hex");
}
