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

// Modèle de vue de la liste d'import (#148) : ce que la boîte de dialogue affiche, sans logique dans
// les composants. Regroupement par source, entrées non importables désactivées avec leur motif,
// doublons, avertissements, secrets, états des sources. Rien n'est coché par défaut.

export const IMPORT_TEXT = {
  button: "Importer depuis mon Claude",
  title: "Importer depuis mon Claude",
  intro:
    "Voici les connecteurs et plugins déjà installés dans Claude Code et Claude Desktop sur votre ordinateur. Rien n'est ajouté tant que vous n'avez rien coché.",
  empty: "Aucun connecteur ni plugin trouvé dans Claude Code ou Claude Desktop",
  claudeAi:
    "Les connecteurs ajoutés sur claude.ai ne peuvent pas être importés : reliez-les une fois dans Open Space.",
  truncated: "La liste est incomplète : certaines entrées ne sont pas affichées.",
  pluginWarning: "Un plugin peut exécuter du code : n'importez que des sources de confiance",
  stdioWarning: "La commande s'exécutera sur votre ordinateur",
  keepSecrets: "Les garder dans le coffre local",
  alreadyInCompany: "déjà dans l'entreprise",
  alsoIn: "aussi dans",
  refusals: {
    unsupported_transport:
      "Ce transport n'est pas pris en charge (seuls stdio, http et sse le sont)",
    headers_helper: "Les en-têtes sont produits par une commande : non pris en charge",
    secret_in_args: "Un secret apparaît dans la commande ou ses arguments",
    shell_metacharacter: "La commande contient un caractère de shell (; | & $ ` < >)",
    unsupported_argument:
      "Un argument contient un espace, un guillemet ou une barre oblique inverse",
    unsupported_program: "Le programme doit être un nom nu (npx, uvx, node…), pas un chemin",
    invalid_url: "URL invalide ou non sécurisée (https exigé)",
    outside_plugins_root: "Plugin installé hors du dossier des plugins d'Open Space",
    too_long: "Commande, URL ou chemin trop long",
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
    claude_code_user: "Claude Code · serveurs de l'utilisateur",
    claude_code_project: "Claude Code · projets",
    claude_code_plugins: "Claude Code · plugins installés",
    claude_desktop: "Claude Desktop",
  } satisfies Record<ToolDiscoverySource, string>,
} as const;

/** Sélection de l'utilisateur : entrées cochées, et parmi elles celles dont on garde les secrets. */
export interface ImportSelection {
  readonly checked: ReadonlySet<string>;
  readonly keepSecrets: ReadonlySet<string>;
}

/** Rien de coché par défaut, aucun secret gardé. */
export const EMPTY_IMPORT_SELECTION: ImportSelection = {
  checked: new Set(),
  keepSecrets: new Set(),
};

export const clearSelection = (): ImportSelection => EMPTY_IMPORT_SELECTION;

const without = (set: ReadonlySet<string>, id: string): Set<string> => {
  const next = new Set(set);
  next.delete(id);
  return next;
};

/** Coche ou décoche une entrée ; la décocher abandonne aussi le rangement de ses secrets. */
export function toggleEntry(selection: ImportSelection, entryId: string): ImportSelection {
  if (selection.checked.has(entryId)) {
    return {
      checked: without(selection.checked, entryId),
      keepSecrets: without(selection.keepSecrets, entryId),
    };
  }
  return { checked: new Set(selection.checked).add(entryId), keepSecrets: selection.keepSecrets };
}

/** « Les garder dans le coffre local » : seulement pour une entrée cochée. */
export function toggleKeepSecrets(selection: ImportSelection, entryId: string): ImportSelection {
  if (!selection.checked.has(entryId)) return selection;
  return {
    checked: selection.checked,
    keepSecrets: selection.keepSecrets.has(entryId)
      ? without(selection.keepSecrets, entryId)
      : new Set(selection.keepSecrets).add(entryId),
  };
}

export interface ImportSecretsView {
  readonly text: string;
  /** Secrets que le bridge ne peut pas ranger (retirés de l'URL, références à des variables) : à saisir à la liaison. */
  readonly otherText: string | null;
  /** La case « Les garder dans le coffre local » est proposée : il y a au moins un secret rangeable. */
  readonly offerKeep: boolean;
  /** La case est utilisable (entrée cochée). */
  readonly canKeep: boolean;
  readonly keep: boolean;
}

export interface ImportEntryView {
  readonly entryId: string;
  readonly name: string;
  readonly kindLabel: "Connecteur" | "Plugin";
  /** URL, commande ou `nom@marketplace · version` ; jamais pour une entrée refusée (rien à montrer). */
  readonly detail: string | null;
  /** Première origine, en clair. */
  readonly origin: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly disabledReason: string | null;
  /** « déjà dans l'entreprise », « aussi dans … ». */
  readonly notes: readonly string[];
  readonly warnings: readonly string[];
  readonly secrets: ImportSecretsView | null;
}

export interface ImportGroupView {
  readonly source: ToolDiscoverySource;
  readonly label: string;
  /** États de lecture en échec (la source, ou un `.mcp.json` de projet). */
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
  /** Aucune entrée trouvée. */
  readonly emptyText: string | null;
  readonly truncatedNotice: string | null;
  readonly claudeAiNotice: string;
  readonly selectedCount: number;
  readonly canImport: boolean;
}

/** Une origine en clair : « Claude Code · projet site ». */
export function originLabel(origin: ImportOrigin): string {
  return origin.source === "claude_code_project" && origin.project !== undefined
    ? `Claude Code · projet ${origin.project}`
    : IMPORT_TEXT.sources[origin.source];
}

function detailOf(entry: ImportEntry): string | null {
  const plugin =
    entry.plugin === undefined
      ? null
      : entry.pluginVersion === undefined
        ? entry.plugin
        : `${entry.plugin} · version ${entry.pluginVersion}`;
  if (!entry.importable) return plugin;
  return entry.tool.url ?? entry.tool.command ?? plugin ?? entry.tool.path ?? null;
}

function viewOf(
  entry: ImportEntry,
  existing: readonly ToolRef[],
  selection: ImportSelection,
): ImportEntryView {
  const availability = entryAvailability(entry, existing);
  const kind = entry.importable ? entry.tool.kind : entry.kind;
  const transport = entry.importable ? entry.tool.transport : entry.transport;
  const checked = availability.selectable && selection.checked.has(entry.entryId);
  const notes: string[] = [];
  if (!availability.selectable && availability.reason === "already_in_company") {
    notes.push(IMPORT_TEXT.alreadyInCompany);
  }
  const others = entry.origins.slice(1);
  if (others.length > 0) notes.push(`${IMPORT_TEXT.alsoIn} ${others.map(originLabel).join(", ")}`);
  const warnings: string[] = [];
  if (kind === "plugin") warnings.push(IMPORT_TEXT.pluginWarning);
  if (transport === "stdio") warnings.push(IMPORT_TEXT.stdioWarning);
  let disabledReason: string | null = null;
  if (!availability.selectable) {
    disabledReason =
      availability.reason === "refused"
        ? IMPORT_TEXT.refusals[availability.refusal]
        : availability.reason === "already_in_company"
          ? IMPORT_TEXT.alreadyInCompany
          : IMPORT_TEXT.invalid;
  }
  const count = entry.secretCount;
  const storable = Math.min(entry.storableSecretCount, count);
  const otherSecrets = count - storable;
  return {
    entryId: entry.entryId,
    name: entry.importable ? entry.tool.name : entry.name,
    kindLabel: kind === "plugin" ? "Plugin" : "Connecteur",
    detail: detailOf(entry),
    origin: originLabel(entry.origins[0]!),
    checked,
    disabled: !availability.selectable,
    disabledReason,
    notes,
    warnings,
    secrets:
      count > 0
        ? {
            text:
              count === 1
                ? "1 secret détecté, il reste sur votre ordinateur"
                : `${count} secrets détectés, ils restent sur votre ordinateur`,
            otherText:
              otherSecrets === 0
                ? null
                : otherSecrets === 1
                  ? "1 secret non rangeable (retiré de l'URL ou référence à une variable) : à saisir lors de la liaison"
                  : `${otherSecrets} secrets non rangeables (retirés de l'URL ou références à des variables) : à saisir lors de la liaison`,
            offerKeep: storable > 0,
            canKeep: storable > 0 && checked,
            keep: storable > 0 && checked && selection.keepSecrets.has(entry.entryId),
          }
        : null,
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
        scope: s.project === undefined ? null : `projet ${s.project}`,
        text: IMPORT_TEXT.sourceStates[s.state as Exclude<DiscoverySourceState, "ok">],
        severity: s.state === "absent" ? ("info" as const) : ("warning" as const),
      }));
    if (entries.length === 0 && states.length === 0) continue;
    groups.push({ source, label: IMPORT_TEXT.sources[source], states, entries });
  }
  return {
    groups,
    emptyText: report.entries.length === 0 ? IMPORT_TEXT.empty : null,
    truncatedNotice: report.truncated ? IMPORT_TEXT.truncated : null,
    claudeAiNotice: IMPORT_TEXT.claudeAi,
    selectedCount,
    canImport: selectedCount > 0,
  };
}
