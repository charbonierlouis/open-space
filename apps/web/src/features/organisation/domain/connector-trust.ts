import type { ClaudeConnector } from "@open-space/shared/domain";

// Lien entre un OUTIL d'agent (`mcp__<serveur>__<outil>`) et un connecteur de Claude Code (#298) :
// fonctions pures, sans entrée-sortie. Le bridge reste seul juge de l'autorisation ; ces règles ne
// servent qu'à proposer le bon bouton et à nommer l'appel dans le fil de la tâche.

/** Les connecteurs du compte claude.ai sont nommés `claude.ai <nom>` par Claude Code. */
const CLAUDE_AI_PREFIX = "claude.ai ";

/**
 * Nom d'un serveur MCP tel que Claude Code l'écrit dans le nom des outils : chaque caractère hors
 * `[A-Za-z0-9_-]` devient `_` (`claude.ai Figma` → `claude_ai_Figma`) ; pour un connecteur claude.ai,
 * les `_` consécutifs sont fusionnés et ceux des extrémités retirés. Même règle que le bridge.
 */
export function normalizeMcpServerName(name: string): string {
  const replaced = name.replace(/[^A-Za-z0-9_-]/g, "_");
  if (!name.startsWith(CLAUDE_AI_PREFIX)) return replaced;
  return replaced.replace(/_+/g, "_").replace(/^_+|_+$/g, "");
}

/** Serveurs (noms normalisés) des connecteurs autorisés automatiquement ; jamais un connecteur géré. */
export function autoAllowedServers(
  connectors: readonly ClaudeConnector[] | null,
): ReadonlySet<string> {
  return new Set(
    (connectors ?? [])
      .filter((connector) => connector.scope !== "managed" && connector.autoAllowed === true)
      .map((connector) => normalizeMcpServerName(connector.name)),
  );
}

/**
 * Le nom du connecteur que « Toujours autoriser ce connecteur » ouvrirait pour l'outil d'un serveur,
 * ou `null` : liste inconnue, serveur inconnu ou ambigu, connecteur géré (non modifiable) ou déjà
 * autorisé automatiquement.
 */
export function connectorTrustTarget(
  connectors: readonly ClaudeConnector[] | null,
  server: string,
): string | null {
  const sharing = (connectors ?? []).filter(
    (connector) => normalizeMcpServerName(connector.name) === server,
  );
  const [only] = sharing;
  if (sharing.length !== 1 || only === undefined) return null;
  return only.scope === "managed" || only.autoAllowed === true ? null : only.name;
}
