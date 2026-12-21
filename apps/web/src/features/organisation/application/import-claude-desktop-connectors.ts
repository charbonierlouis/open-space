import type { ClaudeDesktopConnectorEntry } from "@open-space/shared/domain";
import { claudeDesktopEntryAvailability } from "../domain/claude-desktop-import";
import type { ClaudeConnectorsBridge, ConnectorImportOutcome } from "./claude-connectors-bridge";
import type { ImportSelection } from "./tool-import-list";

/** Résultat de l'import d'une entrée : son nom dans Claude Code (ou d'origine) et l'issue. */
export interface ClaudeDesktopImportRow {
  readonly entryId: string;
  readonly name: string;
  readonly outcome: ConnectorImportOutcome;
}

/**
 * Cas d'usage : importer les connecteurs cochés de Claude Desktop dans Claude Code (#359), UN PAR UN :
 * chaque import demande un accord sur l'ordinateur, donc on attend la réponse avant d'envoyer la
 * suivante. Un refus ou un échec n'arrête pas les suivantes. Une entrée non importable ou déjà dans
 * Claude Code n'est jamais envoyée, même cochée. Aucune donnée secrète ne transite.
 */
export class ImportClaudeDesktopConnectors {
  constructor(
    private readonly deps: {
      readonly bridge: Pick<ClaudeConnectorsBridge, "importFromClaudeDesktop">;
    },
  ) {}

  async execute(input: {
    readonly entries: readonly ClaudeDesktopConnectorEntry[];
    readonly connectorNames: readonly string[];
    readonly selection: ImportSelection;
    /** Nom du connecteur dont l'accord est attendu ; `null` quand l'attente est finie. */
    readonly onWaiting?: (name: string | null) => void;
    /** Annulation (fenêtre fermée) : vérifiée avant chaque entrée, aucun accord invisible n'est demandé. */
    readonly signal?: AbortSignal;
  }): Promise<ClaudeDesktopImportRow[]> {
    const { entries, connectorNames, selection, onWaiting, signal } = input;
    const rows: ClaudeDesktopImportRow[] = [];
    for (const entry of entries) {
      if (signal?.aborted) break;
      if (!selection.checked.has(entry.entryId)) continue;
      if (!entry.importable || !claudeDesktopEntryAvailability(entry, connectorNames).selectable) {
        continue;
      }
      onWaiting?.(entry.name);
      const outcome = await this.deps.bridge.importFromClaudeDesktop(entry.entryId);
      rows.push({ entryId: entry.entryId, name: entry.name, outcome });
    }
    if (rows.length > 0) onWaiting?.(null);
    return rows;
  }
}
