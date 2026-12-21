import { INTERNAL_MCP_SERVER_PREFIX, isInternalMcpServerName } from "@open-space/shared/domain";

/** Caractères que Claude Code garde dans le nom d'un serveur MCP (`mcp__<serveur>__<outil>`). */
const NOT_KEPT = /[^A-Za-z0-9_-]/g;

/** Les connecteurs du compte claude.ai sont nommés `claude.ai <nom>` par Claude Code. */
const CLAUDE_AI_PREFIX = "claude.ai ";

/**
 * Nom d'un serveur MCP tel que Claude Code l'écrit dans le nom des outils : chaque caractère hors
 * `[A-Za-z0-9_-]` devient `_` (`claude.ai Figma` → `claude_ai_Figma`). Pour un connecteur claude.ai,
 * les `_` consécutifs sont fusionnés et ceux des extrémités retirés. Seul ce nom normalisé apparaît
 * dans les noms d'outils : la garde et « Toujours autoriser » raisonnent dessus.
 */
export function normalizeMcpServerName(name: string): string {
  const replaced = name.replace(NOT_KEPT, "_");
  if (!name.startsWith(CLAUDE_AI_PREFIX)) return replaced;
  return replaced.replace(/_+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Le nom (brut) d'un serveur est-il réservé aux serveurs internes d'Open Space (préfixe
 * `open_space`, après normalisation) ? Un tel serveur ne peut être ni listé, ni chargé comme
 * connecteur : il se confondrait avec le verdict, le navigateur, l'organisation ou les livrables.
 */
export function isReservedMcpServerName(name: string): boolean {
  const normalized = normalizeMcpServerName(name);
  const lower = normalized.toLowerCase();
  return (
    isInternalMcpServerName(normalized) ||
    lower === INTERNAL_MCP_SERVER_PREFIX ||
    lower.startsWith(`${INTERNAL_MCP_SERVER_PREFIX}_`)
  );
}
