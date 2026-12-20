import {
  BROWSER_TOOL_ID,
  MAX_TOOL_ID_LENGTH,
  type DiscoveryRefusal,
  type DiscoverySourceState,
  type ToolDiscoverySource,
} from "@open-space/shared/domain";
import { createTool, type ToolDraft, type ToolRef } from "./tool";

// Import des plugins déjà installés dans Claude Code (#148, réduit aux plugins par #290 : les
// connecteurs viennent de Claude Code lui-même). Le bridge lit le registre des plugins de
// l'ordinateur et ne propose que des références de plugin, relatives à son dossier des plugins ; ce fichier porte les
// règles du côté Organisation : clé de doublon face à l'entreprise, identifiant libre, brouillon
// d'ajout, entrée cochable ou non. Les messages du protocole sont traduits en ces types par un
// adapter (`infrastructure/bridge-tool-discovery.ts`).

/** Où une entrée a été trouvée (aujourd'hui toujours le registre des plugins de Claude Code). */
export interface ImportOrigin {
  readonly source: ToolDiscoverySource;
}

/** État de lecture d'une source. */
export interface ImportSourceReport {
  readonly source: ToolDiscoverySource;
  readonly state: DiscoverySourceState;
}

interface ImportEntryBase {
  /** Opaque : clé d'affichage et de sélection. */
  readonly entryId: string;
  /** Au moins une ; la première décide du groupe d'affichage. */
  readonly origins: readonly ImportOrigin[];
  /** Plugin : `nom@marketplace` et version du registre de Claude Code. */
  readonly plugin?: string;
  readonly pluginVersion?: string;
}

/** Entrée découverte : une référence de plugin à proposer, ou un refus avec son motif (sans chemin). */
export type ImportEntry =
  | (ImportEntryBase & { readonly importable: true; readonly tool: ToolRef })
  | (ImportEntryBase & {
      readonly importable: false;
      readonly refusal: DiscoveryRefusal;
      readonly kind: "plugin";
      readonly name: string;
    });

/** Résultat d'une découverte, tel que l'import l'utilise. */
export interface DiscoveryReport {
  readonly sources: readonly ImportSourceReport[];
  readonly entries: readonly ImportEntry[];
  /** Des entrées ou des états ont été omis par le bridge. */
  readonly truncated: boolean;
}

/**
 * Clé de doublon (« la même référence ») : le chemin du plugin. Le navigateur n'a pas de clé (une seule
 * instance, identifiée par son identifiant).
 */
export function toolDuplicateKey(tool: ToolRef): string | null {
  return tool.path !== undefined ? `path:${tool.path.trim()}` : null;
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
  const { kind, name, path } = entry.tool;
  return { id, kind, name, ...(path !== undefined && { path }) };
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
