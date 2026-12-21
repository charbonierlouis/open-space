import type {
  ClaudeDesktopConnectorEntry,
  ClaudeDesktopConnectorRefusal,
} from "@open-space/shared/domain";

/**
 * Une entrée de Claude Desktop est-elle cochable (#359) ? Règle du contexte « import » : le motif du
 * bridge est conservé, et un nom déjà listé par Claude Code (sans casse) la rend « déjà dans Claude
 * Code » même si la liste du bridge était plus ancienne.
 */
export type ClaudeDesktopEntryAvailability =
  | { readonly selectable: true }
  | { readonly selectable: false; readonly refusal: ClaudeDesktopConnectorRefusal };

export function claudeDesktopEntryAvailability(
  entry: ClaudeDesktopConnectorEntry,
  connectorNames: readonly string[],
): ClaudeDesktopEntryAvailability {
  if (!entry.importable) return { selectable: false, refusal: entry.refusal };
  const name = entry.name.toLowerCase();
  if (connectorNames.some((known) => known.toLowerCase() === name)) {
    return { selectable: false, refusal: "already_in_claude_code" };
  }
  return { selectable: true };
}
