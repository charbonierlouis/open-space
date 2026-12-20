import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  BROWSER_TOOL_ID,
  DISCOVERY_ENTRY_ID_PATTERN,
  DISCOVERY_REFUSALS,
  DISCOVERY_SOURCE_STATES,
  MAX_DISCOVERED_TOOL_ORIGINS,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_PLUGIN_VERSION_LENGTH,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  PARENT_PATH_SEGMENT,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
  TOOL_PATH_SEPARATOR,
  TOOL_DISCOVERY_SOURCES,
} from "@open-space/shared/domain";

// Revalidation COMPLÈTE de `tools.discovered` (#148, réduite aux plugins par #290). Ce message porte
// des références de plugin proposées à l'import : le bridge est de confiance, pas ce qui peut arriver sur la
// connexion. Règle : toute forme inattendue, toute valeur hors bornes ou tout champ en trop (un secret
// glissé dans une entrée, un chemin de l'ordinateur) fait rejeter le message entier.

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Un objet qui ne porte QUE ces champs (les facultatifs peuvent manquer, jamais valoir `undefined` JSON). */
const hasOnlyKeys = (value: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.keys(value).every((key) => allowed.includes(key));

const isText = (value: unknown, min: number, max: number): value is string =>
  typeof value === "string" && value.length >= min && value.length <= max;

const isOneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

function isSourceReport(value: unknown): boolean {
  if (!isObject(value) || !hasOnlyKeys(value, ["source", "state"])) return false;
  return (
    isOneOf(value.source, TOOL_DISCOVERY_SOURCES) && isOneOf(value.state, DISCOVERY_SOURCE_STATES)
  );
}

function areOrigins(value: unknown): boolean {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_DISCOVERED_TOOL_ORIGINS) {
    return false;
  }
  const seen = new Set<string>();
  for (const origin of value) {
    if (!isObject(origin) || !hasOnlyKeys(origin, ["source"])) return false;
    if (!isOneOf(origin.source, TOOL_DISCOVERY_SOURCES)) return false;
    const key = origin.source;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

const isToolName = (value: unknown): boolean =>
  isText(value, 1, MAX_TOOL_NAME_LENGTH) && !TOOL_CONTROL_CHARACTERS.test(value as string);

function isPluginPath(value: unknown): boolean {
  if (!isText(value, 1, MAX_TOOL_PATH_LENGTH)) return false;
  const path = value.trim();
  if (path === "" || TOOL_CONTROL_CHARACTERS.test(path)) return false;
  if (ABSOLUTE_TOOL_PATH_PATTERN.test(path)) return false;
  return !path.split(TOOL_PATH_SEPARATOR).includes(PARENT_PATH_SEGMENT);
}

/** Référence importable : un plugin (+ chemin relatif au dossier des plugins). */
function isImportableRef(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (value.kind !== "plugin" || !isToolName(value.name)) return false;
  if (!isText(value.id, 1, MAX_TOOL_ID_LENGTH) || !TOOL_ID_PATTERN.test(value.id)) return false;
  if (value.id === BROWSER_TOOL_ID) return false;
  return hasOnlyKeys(value, ["id", "kind", "name", "path"]) && isPluginPath(value.path);
}

const BASE_KEYS = ["entryId", "origins", "importable", "plugin", "pluginVersion"];

function isEntry(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!isText(value.entryId, 1, 64) || !DISCOVERY_ENTRY_ID_PATTERN.test(value.entryId))
    return false;
  if (!areOrigins(value.origins)) return false;
  if (value.plugin !== undefined && !isText(value.plugin, 1, MAX_TOOL_NAME_LENGTH)) return false;
  if (
    value.pluginVersion !== undefined &&
    !isText(value.pluginVersion, 1, MAX_PLUGIN_VERSION_LENGTH)
  ) {
    return false;
  }
  if (value.importable === true) {
    return hasOnlyKeys(value, [...BASE_KEYS, "tool"]) && isImportableRef(value.tool);
  }
  if (value.importable !== false) return false;
  // Refusée : ni chemin, ni référence (`hasOnlyKeys` écarte aussi toute référence).
  if (!hasOnlyKeys(value, [...BASE_KEYS, "refusal", "kind", "name"])) return false;
  if (!isOneOf(value.refusal, DISCOVERY_REFUSALS) || value.kind !== "plugin") return false;
  return isToolName(value.name);
}

/**
 * `tools.discovered` : l'enveloppe et les états de source sont validés STRICTEMENT (sinon le message est
 * rejeté). Une entrée fautive (forme, bornes, secret, référence refusée par les règles du domaine) est
 * ÉCARTÉE, jamais relayée, et `truncated` passe à `true` : un bridge qui se trompe sur une entrée ne
 * prive pas l'utilisateur des autres. Les entrées gardées sont uniques par `entryId`.
 */
export function sanitizeToolsDiscovered(
  value: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!hasOnlyKeys(value, ["type", "sources", "entries", "truncated"])) return null;
  const { sources, entries, truncated } = value;
  if (typeof truncated !== "boolean") return null;
  if (!Array.isArray(sources) || sources.length > MAX_DISCOVERY_SOURCE_REPORTS) return null;
  if (!sources.every(isSourceReport)) return null;
  if (!Array.isArray(entries) || entries.length > MAX_DISCOVERED_TOOLS) return null;
  const seen = new Set<string>();
  const kept = entries.filter((entry) => {
    if (!isEntry(entry)) return false;
    const id = (entry as { entryId: string }).entryId;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return {
    type: value.type,
    sources,
    entries: kept,
    truncated: truncated || kept.length < entries.length,
  };
}
