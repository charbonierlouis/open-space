import {
  TOOL_DISCOVERY_SOURCES,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
} from "@open-space/shared/domain";
import type { ToolRef } from "../domain/tool";
import {
  entryAvailability,
  type DiscoveryReport,
  type ImportEntry,
  type ImportOrigin,
} from "../domain/tool-import";
import type { ClaudeDesktopListing } from "./claude-connectors-bridge";
import { buildClaudeDesktopGroup, type ClaudeDesktopGroupView } from "./claude-desktop-import-list";

// Modèle de vue de la liste d'import (#148, #290, #359) : ce que la boîte
// de dialogue affiche, sans logique dans les composants. Entrées non importables désactivées avec leur
// motif, doublons, avertissements, états de la source. Rien n'est coché par défaut. Les connecteurs ne
// s'importent pas depuis Claude Code (ils y sont lus) ; ceux de Claude Desktop forment un second groupe.

export const IMPORT_TEXT = {
  button: "Importer depuis Claude",
  title: "Importer depuis Claude",
  subtitle: "Plugins de Claude Code et connecteurs de Claude Desktop",
  /** Sous-titre quand Claude Desktop n'est pas proposé (création de l'entreprise, bridge sous v29). */
  pluginsSubtitle: "Plugins de Claude Code",
  intro:
    "Voici ce qui est déjà installé sur votre ordinateur. Rien n'est ajouté tant que vous n'avez rien coché.",
  empty: "Aucun plugin trouvé dans Claude Code",
  connectorsNotice:
    "Les connecteurs déjà présents dans Claude Code ne s'importent pas : ils sont lus directement (section « Connecteurs »).",
  truncated: "La liste est incomplète : certaines entrées ne sont pas affichées.",
  pluginWarning: "Un plugin peut exécuter du code : n'importez que des sources de confiance",
  alreadyInCompany: "déjà dans l'entreprise",
  alsoIn: "aussi dans",
  refusals: {
    outside_plugins_root: "Plugin installé hors du dossier des plugins d'Open Space",
    too_long: "Chemin trop long",
    invalid_entry: "Déclaration incomplète ou mal formée",
  } satisfies Record<DiscoveryRefusal, string>,
  invalid: "Référence refusée par les règles des outils",
  sourceStates: {
    absent: "fichier introuvable",
    unreadable: "illisible",
    invalid: "format invalide",
    too_large: "trop volumineux",
  } satisfies Record<Exclude<DiscoverySourceState, "ok">, string>,
  sources: {
    claude_code_plugins: "Plugins de Claude Code",
  } satisfies Record<ToolDiscoverySource, string>,
} as const;

/** Sélection de l'utilisateur : entrées cochées. */
export interface ImportSelection {
  readonly checked: ReadonlySet<string>;
}

/** Rien de coché par défaut. */
export const EMPTY_IMPORT_SELECTION: ImportSelection = { checked: new Set() };

export const clearSelection = (): ImportSelection => EMPTY_IMPORT_SELECTION;

/** Coche ou décoche une entrée. */
export function toggleEntry(selection: ImportSelection, entryId: string): ImportSelection {
  const checked = new Set(selection.checked);
  if (!checked.delete(entryId)) checked.add(entryId);
  return { checked };
}

export interface ImportEntryView {
  readonly entryId: string;
  readonly name: string;
  readonly kindLabel: "Plugin" | "Connecteur";
  /** `nom@marketplace · version`, ou chemin relatif ; jamais pour une entrée refusée (rien à montrer). */
  readonly detail: string | null;
  /** Première origine, en clair. */
  readonly origin: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly disabledReason: string | null;
  /** « déjà dans l'entreprise », « aussi dans … ». */
  readonly notes: readonly string[];
  readonly warnings: readonly string[];
  /** Connecteur de Claude Desktop : nom d'origine, seulement s'il diffère du nom dans Claude Code (texte non fiable). */
  readonly originalName?: string;
  /** Connecteur de Claude Desktop : « N secret(s) repris de Claude Desktop, jamais affichés ». */
  readonly secretsNote?: string;
}

export interface ImportGroupView {
  readonly source: ToolDiscoverySource;
  readonly label: string;
  /** États de lecture en échec de la source. */
  readonly states: readonly {
    readonly scope: string | null;
    readonly text: string;
    /** `info` : une source absente est banale ; `warning` : illisible, invalide ou trop volumineuse. */
    readonly severity: "info" | "warning";
  }[];
  readonly entries: readonly ImportEntryView[];
}

export interface ImportListView {
  readonly groups: readonly ImportGroupView[];
  /** Groupe « Connecteurs de Claude Desktop » ; `null` quand l'ordinateur ne le propose pas (bridge sous v29). */
  readonly desktop: ClaudeDesktopGroupView | null;
  /** Sous-titre de la boîte : cite Claude Desktop seulement si son groupe est présent. */
  readonly subtitle: string;
  /** Aucune entrée trouvée. */
  readonly emptyText: string | null;
  readonly truncatedNotice: string | null;
  /** Rappel : les connecteurs ne s'importent pas, ils sont lus dans Claude Code. */
  readonly claudeAiNotice: string;
  readonly selectedCount: number;
  readonly canImport: boolean;
}

/** Une origine en clair : « Claude Code · plugins installés ». */
export function originLabel(origin: ImportOrigin): string {
  return IMPORT_TEXT.sources[origin.source];
}

function detailOf(entry: ImportEntry): string | null {
  const plugin =
    entry.plugin === undefined
      ? null
      : entry.pluginVersion === undefined
        ? entry.plugin
        : `${entry.plugin} · version ${entry.pluginVersion}`;
  if (!entry.importable) return plugin;
  return plugin ?? entry.tool.path ?? null;
}

function viewOf(
  entry: ImportEntry,
  existing: readonly ToolRef[],
  selection: ImportSelection,
): ImportEntryView {
  const availability = entryAvailability(entry, existing);
  const checked = availability.selectable && selection.checked.has(entry.entryId);
  const notes: string[] = [];
  if (!availability.selectable && availability.reason === "already_in_company") {
    notes.push(IMPORT_TEXT.alreadyInCompany);
  }
  const others = entry.origins.slice(1);
  if (others.length > 0) notes.push(`${IMPORT_TEXT.alsoIn} ${others.map(originLabel).join(", ")}`);
  let disabledReason: string | null = null;
  if (!availability.selectable) {
    disabledReason =
      availability.reason === "refused"
        ? IMPORT_TEXT.refusals[availability.refusal]
        : availability.reason === "already_in_company"
          ? IMPORT_TEXT.alreadyInCompany
          : IMPORT_TEXT.invalid;
  }
  return {
    entryId: entry.entryId,
    name: entry.importable ? entry.tool.name : entry.name,
    kindLabel: "Plugin",
    detail: detailOf(entry),
    origin: originLabel(entry.origins[0]!),
    checked,
    disabled: !availability.selectable,
    disabledReason,
    notes,
    warnings: [IMPORT_TEXT.pluginWarning],
  };
}

/**
 * Liste d'import : groupes dans l'ordre des sources, une entrée dans le groupe de sa première origine.
 * Un groupe n'existe que s'il a des entrées ou une source en échec.
 */
export function buildImportList(input: {
  readonly report: DiscoveryReport;
  readonly existing: readonly ToolRef[];
  readonly selection: ImportSelection;
  /** Claude Desktop (#359) : absent, aucun groupe. */
  readonly desktop?: ClaudeDesktopListing;
  readonly claudeDesktopSelection?: ImportSelection;
  /** Noms des connecteurs de Claude Code, pour marquer « Déjà dans Claude Code ». */
  readonly connectorNames?: readonly string[];
}): ImportListView {
  const { report, existing, selection } = input;
  const groups: ImportGroupView[] = [];
  let selectedCount = 0;
  for (const source of TOOL_DISCOVERY_SOURCES) {
    const entries = report.entries
      .filter((entry) => entry.origins[0]?.source === source)
      .map((entry) => viewOf(entry, existing, selection));
    selectedCount += entries.filter((entry) => entry.checked).length;
    const states = report.sources
      .filter((s) => s.source === source && s.state !== "ok")
      .map((s) => ({
        scope: null,
        text: IMPORT_TEXT.sourceStates[s.state as Exclude<DiscoverySourceState, "ok">],
        severity: s.state === "absent" ? ("info" as const) : ("warning" as const),
      }));
    if (entries.length === 0 && states.length === 0) continue;
    groups.push({ source, label: IMPORT_TEXT.sources[source], states, entries });
  }
  const desktop = input.desktop
    ? buildClaudeDesktopGroup({
        desktop: input.desktop,
        connectorNames: input.connectorNames ?? [],
        selection: input.claudeDesktopSelection ?? EMPTY_IMPORT_SELECTION,
      })
    : null;
  selectedCount += desktop?.selectedCount ?? 0;
  return {
    groups,
    desktop,
    subtitle: desktop ? IMPORT_TEXT.subtitle : IMPORT_TEXT.pluginsSubtitle,
    emptyText: report.entries.length === 0 ? IMPORT_TEXT.empty : null,
    truncatedNotice: report.truncated ? IMPORT_TEXT.truncated : null,
    claudeAiNotice: IMPORT_TEXT.connectorsNotice,
    selectedCount,
    canImport: selectedCount > 0,
  };
}
