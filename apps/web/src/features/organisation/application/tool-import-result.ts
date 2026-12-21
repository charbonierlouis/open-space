import type { ClaudeDesktopImportFailureReason } from "@open-space/shared/domain";
import type { ConnectorLinkFailure } from "./claude-connectors-bridge";
import type { ClaudeDesktopImportRow } from "./import-claude-desktop-connectors";
import type { ImportOutcome } from "./import-installed-tools";

export interface ImportResultRow {
  readonly entryId: string;
  readonly name: string;
  readonly status: "added" | "failed";
  readonly text: string;
}

export interface ImportResultView {
  readonly summary: string;
  readonly rows: readonly ImportResultRow[];
  /** Au moins un refus : le résultat est partiel. */
  readonly partial: boolean;
  /** Ajouter n'est pas relier : la confirmation locale reste à faire. */
  readonly linkNotice: string | null;
  /** La liste n'est plus à jour (entrée modifiée ou inconnue) : proposer de relancer la recherche. */
  readonly retryable?: true;
}

const LINK_NOTICE =
  "Les plugins importés restent « À relier » : la confirmation locale reste nécessaire sur votre ordinateur.";

/** Pourquoi un connecteur de Claude Desktop n'a pas été ajouté, en clair. */
const DESKTOP_FAILURES: Record<ClaudeDesktopImportFailureReason | ConnectorLinkFailure, string> = {
  declined: "Refusé sur votre ordinateur",
  no_local_approval: "Aucun accord possible sur votre ordinateur",
  timeout: "Accord non donné à temps sur votre ordinateur",
  changed: "Modifié depuis la recherche : relancez la recherche",
  unknown_entry: "La liste n'est plus à jour : relancez la recherche",
  not_importable: "Entrée non importable",
  program_not_found: "Programme introuvable sur votre ordinateur",
  already_exists: "Déjà dans Claude Code",
  binary_not_found: "Claude Code introuvable sur votre ordinateur",
  failed: "L'ajout a échoué",
  not_linked: "Ordinateur non relié",
  no_answer: "Aucune réponse de l'ordinateur : vérifiez la section Connecteurs de Claude Code",
};

const RETRYABLE: readonly string[] = ["changed", "unknown_entry"];

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/**
 * Résultat de l'import affiché par entrée : ajout ou refus. Plugins d'abord, puis les connecteurs de
 * Claude Desktop (#359), chacun avec son issue.
 */
export function importResultView(
  outcome: ImportOutcome,
  desktop: readonly ClaudeDesktopImportRow[] = [],
): ImportResultView {
  const desktopAdded = desktop.filter((row) => row.outcome.ok);
  const desktopFailed = desktop.filter((row) => !row.outcome.ok);
  const rows: ImportResultRow[] = [
    ...outcome.added.map(({ entryId, tool }): ImportResultRow => ({
      entryId,
      name: tool.name,
      status: "added",
      text: "Ajouté",
    })),
    ...outcome.failed.map(({ entryId, name, message }): ImportResultRow => ({
      entryId,
      name,
      status: "failed",
      text: `Non ajouté : ${message}`,
    })),
    ...desktop.map(({ entryId, name, outcome: result }): ImportResultRow => ({
      entryId,
      name,
      status: result.ok ? "added" : "failed",
      text: result.ok ? "Ajouté à Claude Code" : `Non ajouté : ${DESKTOP_FAILURES[result.reason]}`,
    })),
  ];
  const failedCount = outcome.failed.length + desktopFailed.length;
  const parts = [
    outcome.added.length > 0
      ? plural(outcome.added.length, "outil ajouté", "outils ajoutés")
      : null,
    desktopAdded.length > 0
      ? plural(desktopAdded.length, "connecteur ajouté", "connecteurs ajoutés")
      : null,
    failedCount > 0 ? plural(failedCount, "non ajouté", "non ajoutés") : null,
  ].filter((part): part is string => part !== null);
  const retryable = desktop.some(
    (row) => !row.outcome.ok && RETRYABLE.includes(row.outcome.reason),
  );
  return {
    summary: parts.join(", ") || "Aucun outil ajouté",
    rows,
    partial: failedCount > 0,
    linkNotice: outcome.added.length > 0 ? LINK_NOTICE : null,
    ...(retryable && { retryable: true as const }),
  };
}
