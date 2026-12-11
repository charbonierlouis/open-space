import {
  BROWSER_TOOL_ID,
  MAX_TOOL_ID_LENGTH,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
} from "@open-space/shared/domain";
import {
  createTool,
  type ToolDraft,
  type ToolKind,
  type ToolRef,
  type ToolTransport,
} from "./tool";

// Import des connecteurs et plugins déjà installés dans Claude (#148). Le bridge lit les
// configurations de l'ordinateur et ne propose que des références SANS secret ; ce fichier porte les
// règles du côté Organisation : clé de doublon face à l'entreprise, identifiant libre, brouillon
// d'ajout, entrée cochable ou non. Les messages du protocole sont traduits en ces types par un
// adapter (`infrastructure/bridge-tool-discovery.ts`).

/** Où une entrée a été trouvée ; `project` est le NOM du projet, jamais son chemin. */
export interface ImportOrigin {
  readonly source: ToolDiscoverySource;
  readonly project?: string;
}

/** État de lecture d'une source (un `.mcp.json` de projet illisible porte son `project`). */
export interface ImportSourceReport {
  readonly source: ToolDiscoverySource;
  readonly state: DiscoverySourceState;
  readonly project?: string;
}

interface ImportEntryBase {
  /** Opaque : sert seulement à demander le rangement des secrets au bridge. */
  readonly entryId: string;
  /** Au moins une ; la première décide du groupe d'affichage. */
  readonly origins: readonly ImportOrigin[];
  /** NOMBRE de secrets laissés sur l'ordinateur (jamais leurs noms ni leurs valeurs). */
  readonly secretCount: number;
  /**
   * Parmi eux, ceux que le bridge sait ranger dans le coffre local (en-têtes et variables littéraux) :
   * au plus `secretCount`. Les autres (parties retirées de l'URL, références `${VAR}`) se saisissent
   * à la liaison.
   */
  readonly storableSecretCount: number;
  /** Plugin : `nom@marketplace` et version du registre de Claude Code. */
  readonly plugin?: string;
  readonly pluginVersion?: string;
}

/** Entrée découverte : une référence à proposer, ou un refus avec son motif (sans commande ni URL). */
export type ImportEntry =
  | (ImportEntryBase & { readonly importable: true; readonly tool: ToolRef })
  | (ImportEntryBase & {
      readonly importable: false;
      readonly refusal: DiscoveryRefusal;
      readonly kind: Exclude<ToolKind, "browser">;
      readonly name: string;
      readonly transport?: ToolTransport;
    });

/** Résultat d'une découverte, tel que l'import l'utilise. */
export interface DiscoveryReport {
  readonly sources: readonly ImportSourceReport[];
  readonly entries: readonly ImportEntry[];
  /** Des entrées ou des états ont été omis par le bridge. */
  readonly truncated: boolean;
}

/**
 * Clé de doublon (« la même référence ») : URL normalisée comme `new URL(x).href`, commande, ou chemin
 * de plugin. Préfixée par la sorte de champ : une commande et une URL de même texte restent distinctes.
 * Le navigateur n'a pas de clé (une seule instance, identifiée par son identifiant).
 */
export function toolDuplicateKey(tool: ToolRef): string | null {
  if (tool.url !== undefined) {
    let normalised = tool.url;
    try {
      const parsed = new URL(tool.url);
      // Le fragment n'est jamais envoyé au serveur (et le bridge l'a retiré) : `https://x/#` est `https://x/`.
      parsed.hash = "";
      normalised = parsed.href;
    } catch {
      // URL illisible : le texte brut sert de clé, et la validation du domaine la refusera.
    }
    return `url:${normalised}`;
  }
  if (tool.command !== undefined) return `command:${tool.command.trim()}`;
  if (tool.path !== undefined) return `path:${tool.path.trim()}`;
  return null;
}

/** Identifiant libre : l'identifiant suggéré, sinon suffixé (`-2`, `-3`…) sans dépasser la longueur permise. */
export function uniqueToolId(base: string, taken: ReadonlySet<string>): string {
  if (base !== BROWSER_TOOL_ID && !taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_TOOL_ID_LENGTH - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (candidate !== BROWSER_TOOL_ID && !taken.has(candidate)) return candidate;
  }
}

/**
 * Brouillon d'ajout d'une entrée importable, recopié champ par champ (un champ en trop n'est jamais
 * emporté) ; `null` pour une entrée refusée.
 */
export function draftOfImportEntry(entry: ImportEntry, id: string): ToolDraft | null {
  if (!entry.importable) return null;
  const { kind, name, transport, url, command, path } = entry.tool;
  return {
    id,
    kind,
    name,
    ...(transport !== undefined && { transport }),
    ...(url !== undefined && { url }),
    ...(command !== undefined && { command }),
    ...(path !== undefined && { path }),
  };
}

/** Pourquoi une entrée ne se coche pas. */
export type EntryAvailability =
  | { readonly selectable: true }
  | { readonly selectable: false; readonly reason: "refused"; readonly refusal: DiscoveryRefusal }
  | { readonly selectable: false; readonly reason: "already_in_company" }
  | { readonly selectable: false; readonly reason: "invalid" };

/**
 * Une entrée se coche si elle est importable, valide pour le domaine (mêmes règles que l'ajout
 * manuel) et pas déjà dans l'entreprise (même clé de doublon, sous n'importe quel identifiant).
 */
export function entryAvailability(
  entry: ImportEntry,
  existing: readonly ToolRef[],
): EntryAvailability {
  if (!entry.importable) return { selectable: false, reason: "refused", refusal: entry.refusal };
  const key = toolDuplicateKey(entry.tool);
  if (key !== null && existing.some((tool) => toolDuplicateKey(tool) === key)) {
    return { selectable: false, reason: "already_in_company" };
  }
  const draft = draftOfImportEntry(entry, entry.tool.id);
  if (draft === null || !createTool(draft).ok) return { selectable: false, reason: "invalid" };
  return { selectable: true };
}
