import {
  MAX_CLAUDE_DESKTOP_SECRET_COUNT,
  type ClaudeDesktopConnectorEntry,
  type ClaudeDesktopConnectorRefusal,
  type ClaudeDesktopSourceState,
} from "@open-space/shared/domain";
import { claudeDesktopEntryAvailability } from "../domain/claude-desktop-import";
import type { ClaudeDesktopListing } from "./claude-connectors-bridge";
import type { ImportEntryView, ImportSelection } from "./tool-import-list";

// Modèle de vue du groupe « Connecteurs de Claude Desktop » (#359) : ce que la boîte d'import affiche,
// sans logique dans les composants. Claude Desktop n'est qu'une SOURCE : un connecteur importé est
// ajouté à Claude Code, jamais à l'entreprise. Aucun secret n'est connu du site : seul leur nombre.

export const CLAUDE_DESKTOP_IMPORT_TEXT = {
  label: "Connecteurs de Claude Desktop",
  mention:
    "Les connecteurs importés sont ajoutés à Claude Code et disponibles pour tous vos agents",
  origin: "Claude Desktop",
  empty: "Aucun connecteur trouvé dans Claude Desktop",
  truncated: "La liste est incomplète : certains connecteurs ne sont pas affichés.",
  pending: "Recherche des connecteurs de Claude Desktop…",
  noAnswer: "Les connecteurs de Claude Desktop n'ont pas pu être lus",
  refusals: {
    already_in_claude_code: "Déjà dans Claude Code",
    duplicate_name: "Nom en double dans Claude Desktop",
    unsupported_transport: "Transport non pris en charge",
    invalid_name: "Nom non utilisable dans Claude Code",
    invalid_command: "Programme non valide",
    invalid_url: "Adresse non valide",
  } satisfies Record<ClaudeDesktopConnectorRefusal, string>,
  sourceStates: {
    absent: "Claude Desktop introuvable sur cet ordinateur",
    unreadable: "Configuration de Claude Desktop illisible",
    invalid: "Configuration de Claude Desktop invalide",
    too_large: "Configuration de Claude Desktop trop volumineuse",
    unsupported_platform: "Claude Desktop n'existe pas sur cette plateforme",
  } satisfies Record<Exclude<ClaudeDesktopSourceState, "ok">, string>,
} as const;

/** « N secret(s) repris de Claude Desktop, jamais affichés » ; « 99+ » au plafond ; rien s'il n'y en a pas. */
export function secretsNote(count: number): string | null {
  if (count <= 0) return null;
  const shown =
    count >= MAX_CLAUDE_DESKTOP_SECRET_COUNT ? `${MAX_CLAUDE_DESKTOP_SECRET_COUNT}+` : `${count}`;
  return count === 1
    ? "1 secret repris de Claude Desktop, jamais affiché"
    : `${shown} secrets repris de Claude Desktop, jamais affichés`;
}

export interface ClaudeDesktopGroupView {
  readonly label: string;
  readonly mention: string;
  /** État de la source ou de la recherche, dit dans le groupe sans bloquer les plugins. */
  readonly states: readonly { readonly text: string; readonly severity: "info" | "warning" }[];
  readonly truncatedNotice: string | null;
  readonly entries: readonly ImportEntryView[];
  readonly selectedCount: number;
  /** La réponse du bridge est attendue : les cases ne sont pas encore cochables. */
  readonly pending: boolean;
}

function endpointOf(entry: ClaudeDesktopConnectorEntry): string | null {
  if (entry.transport === "stdio") return entry.program ?? null;
  if (entry.transport === "other") return null;
  return entry.url ?? null;
}

function viewOf(
  entry: ClaudeDesktopConnectorEntry,
  connectorNames: readonly string[],
  selection: ImportSelection,
): ImportEntryView {
  const availability = claudeDesktopEntryAvailability(entry, connectorNames);
  const name = entry.name ?? entry.sourceName;
  const note = secretsNote(entry.secretCount);
  return {
    entryId: entry.entryId,
    name,
    kindLabel: "Connecteur",
    detail: endpointOf(entry),
    origin: CLAUDE_DESKTOP_IMPORT_TEXT.origin,
    checked: availability.selectable && selection.checked.has(entry.entryId),
    disabled: !availability.selectable,
    disabledReason: availability.selectable
      ? null
      : CLAUDE_DESKTOP_IMPORT_TEXT.refusals[availability.refusal],
    notes: [],
    warnings: [],
    ...(name !== entry.sourceName && { originalName: entry.sourceName }),
    ...(note !== null && { secretsNote: note }),
  };
}

/** Groupe « Connecteurs de Claude Desktop » : entrées, états de la source, nombre de cases cochées. */
export function buildClaudeDesktopGroup(input: {
  readonly desktop: ClaudeDesktopListing;
  readonly connectorNames: readonly string[];
  readonly selection: ImportSelection;
}): ClaudeDesktopGroupView {
  const { desktop, connectorNames, selection } = input;
  const base = {
    label: CLAUDE_DESKTOP_IMPORT_TEXT.label,
    mention: CLAUDE_DESKTOP_IMPORT_TEXT.mention,
    pending: desktop.state === "pending",
  };
  switch (desktop.state) {
    case "pending":
      return {
        ...base,
        states: [{ text: CLAUDE_DESKTOP_IMPORT_TEXT.pending, severity: "info" }],
        truncatedNotice: null,
        entries: [],
        selectedCount: 0,
      };
    case "no_answer":
      return {
        ...base,
        states: [{ text: CLAUDE_DESKTOP_IMPORT_TEXT.noAnswer, severity: "warning" }],
        truncatedNotice: null,
        entries: [],
        selectedCount: 0,
      };
    case "ok": {
      const entries = desktop.entries.map((entry) => viewOf(entry, connectorNames, selection));
      return {
        ...base,
        states:
          entries.length === 0
            ? [{ text: CLAUDE_DESKTOP_IMPORT_TEXT.empty, severity: "info" }]
            : [],
        truncatedNotice: desktop.truncated ? CLAUDE_DESKTOP_IMPORT_TEXT.truncated : null,
        entries,
        selectedCount: entries.filter((entry) => entry.checked).length,
      };
    }
    default:
      return {
        ...base,
        states: [
          {
            text: CLAUDE_DESKTOP_IMPORT_TEXT.sourceStates[desktop.state],
            severity:
              desktop.state === "absent" || desktop.state === "unsupported_platform"
                ? "info"
                : "warning",
          },
        ],
        truncatedNotice: null,
        entries: [],
        selectedCount: 0,
      };
  }
}
