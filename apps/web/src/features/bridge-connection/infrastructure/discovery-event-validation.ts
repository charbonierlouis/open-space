import { MAX_PROJECT_NAME_LENGTH } from "@open-space/shared/contracts";
import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  BROWSER_TOOL_ID,
  COMMAND_ARGUMENT_SEPARATOR,
  COMMAND_QUOTING_CHARACTERS,
  DISCOVERY_ENTRY_ID_PATTERN,
  DISCOVERY_REFUSALS,
  DISCOVERY_SOURCE_STATES,
  LOCAL_TOOL_HOSTS,
  MAX_DISCOVERED_SECRET_COUNT,
  MAX_DISCOVERED_TOOL_ORIGINS,
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  MAX_PLUGIN_VERSION_LENGTH,
  MAX_STORED_SECRETS_ENTRIES,
  MAX_TOOL_COMMAND_LENGTH,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  MAX_TOOL_URL_LENGTH,
  PARENT_PATH_SEGMENT,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  STDIO_PROGRAM_PATTERN,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
  TOOL_PATH_SEPARATOR,
  TOOL_SECRETS_OUTCOMES,
  TOOL_SECRETS_REQUEST_ID_PATTERN,
  TOOL_TRANSPORTS,
  TOOL_DISCOVERY_SOURCES,
} from "@open-space/shared/domain";

// Revalidation COMPLÈTE de `tools.discovered` et `tools.secrets_stored` (#148). Ces messages portent
// des références proposées à l'import : le bridge est de confiance, pas ce qui peut arriver sur la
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

const isBoundedInt = (value: unknown, min: number, max: number): boolean =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

const KINDS = ["connector", "plugin"] as const;

/** Nom de projet : son nom seulement, jamais son chemin ; une source de projet seulement en porte un. */
function isProjectName(value: unknown): boolean {
  return isText(value, 1, MAX_PROJECT_NAME_LENGTH);
}

function isSourceReport(value: unknown): boolean {
  if (!isObject(value) || !hasOnlyKeys(value, ["source", "state", "project"])) return false;
  if (!isOneOf(value.source, TOOL_DISCOVERY_SOURCES)) return false;
  if (!isOneOf(value.state, DISCOVERY_SOURCE_STATES)) return false;
  if (value.project === undefined) return true;
  return value.source === "claude_code_project" && isProjectName(value.project);
}

function areOrigins(value: unknown): boolean {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_DISCOVERED_TOOL_ORIGINS) {
    return false;
  }
  const seen = new Set<string>();
  for (const origin of value) {
    if (!isObject(origin) || !hasOnlyKeys(origin, ["source", "project"])) return false;
    if (!isOneOf(origin.source, TOOL_DISCOVERY_SOURCES)) return false;
    if (origin.project !== undefined) {
      if (origin.source !== "claude_code_project" || !isProjectName(origin.project)) return false;
    }
    const key = `${origin.source}\u0000${origin.project ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

const isToolName = (value: unknown): boolean =>
  isText(value, 1, MAX_TOOL_NAME_LENGTH) && !TOOL_CONTROL_CHARACTERS.test(value as string);

function isCommand(value: unknown): boolean {
  if (!isText(value, 1, MAX_TOOL_COMMAND_LENGTH)) return false;
  const command = value.trim();
  if (command === "" || TOOL_CONTROL_CHARACTERS.test(command)) return false;
  if (SHELL_METACHARACTERS.test(command) || SECRET_IN_COMMAND.test(command)) return false;
  if (COMMAND_QUOTING_CHARACTERS.test(command)) return false;
  const [program = ""] = command.split(COMMAND_ARGUMENT_SEPARATOR);
  return STDIO_PROGRAM_PATTERN.test(program);
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function isUrl(value: unknown): boolean {
  if (!isText(value, 1, MAX_TOOL_URL_LENGTH)) return false;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  if (url.hostname === "") return false;
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && LOCAL_TOOL_HOSTS.includes(url.hostname);
  if (!secure && !local) return false;
  if (url.hash !== "" || url.username !== "" || url.password !== "") return false;
  for (const [name, parameter] of url.searchParams) {
    if (SECRET_PARAMETER_NAME.test(name)) return false;
    // Défense en profondeur : un jeton connu (`ghp_…`, `sk-…`) en valeur de paramètre.
    if (SECRET_IN_COMMAND.test(parameter)) return false;
  }
  // … ou dans un segment du chemin (`/s/sk-ant-…/mcp`), testé segment par segment.
  return !url.pathname.split("/").some((segment) => SECRET_IN_COMMAND.test(safeDecode(segment)));
}

function isPluginPath(value: unknown): boolean {
  if (!isText(value, 1, MAX_TOOL_PATH_LENGTH)) return false;
  const path = value.trim();
  if (path === "" || TOOL_CONTROL_CHARACTERS.test(path)) return false;
  if (ABSOLUTE_TOOL_PATH_PATTERN.test(path)) return false;
  return !path.split(TOOL_PATH_SEPARATOR).includes(PARENT_PATH_SEGMENT);
}

/** Référence importable : connecteur (`stdio` + commande, `http` / `sse` + URL) ou plugin (+ chemin relatif). */
function isImportableRef(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!isOneOf(value.kind, KINDS) || !isToolName(value.name)) return false;
  if (!isText(value.id, 1, MAX_TOOL_ID_LENGTH) || !TOOL_ID_PATTERN.test(value.id)) return false;
  if (value.id === BROWSER_TOOL_ID) return false;
  if (value.kind === "plugin") {
    return hasOnlyKeys(value, ["id", "kind", "name", "path"]) && isPluginPath(value.path);
  }
  if (!isOneOf(value.transport, TOOL_TRANSPORTS)) return false;
  return value.transport === "stdio"
    ? hasOnlyKeys(value, ["id", "kind", "name", "transport", "command"]) && isCommand(value.command)
    : hasOnlyKeys(value, ["id", "kind", "name", "transport", "url"]) && isUrl(value.url);
}

const BASE_KEYS = [
  "entryId",
  "origins",
  "secretCount",
  "storableSecretCount",
  "importable",
  "plugin",
  "pluginVersion",
];

function isEntry(value: unknown): boolean {
  if (!isObject(value)) return false;
  if (!isText(value.entryId, 1, 64) || !DISCOVERY_ENTRY_ID_PATTERN.test(value.entryId))
    return false;
  if (!areOrigins(value.origins)) return false;
  if (!isBoundedInt(value.secretCount, 0, MAX_DISCOVERED_SECRET_COUNT)) return false;
  // Rangeables : au plus `secretCount` (le reste se saisit à la liaison).
  if (!isBoundedInt(value.storableSecretCount, 0, value.secretCount as number)) return false;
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
  // Refusée : ni commande, ni URL, ni chemin (`hasOnlyKeys` écarte aussi toute référence).
  if (!hasOnlyKeys(value, [...BASE_KEYS, "refusal", "kind", "name", "transport"])) return false;
  if (!isOneOf(value.refusal, DISCOVERY_REFUSALS) || !isOneOf(value.kind, KINDS)) return false;
  if (!isToolName(value.name)) return false;
  return value.transport === undefined || isOneOf(value.transport, TOOL_TRANSPORTS);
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

/** `tools.secrets_stored` : une issue (sans valeur) par couple, au plus `MAX_STORED_SECRETS_ENTRIES`. */
export function isValidSecretsStored(value: Record<string, unknown>): boolean {
  if (!hasOnlyKeys(value, ["type", "requestId", "results"])) return false;
  const { requestId, results } = value;
  if (!isText(requestId, 1, 64) || !TOOL_SECRETS_REQUEST_ID_PATTERN.test(requestId)) return false;
  if (!Array.isArray(results) || results.length > MAX_STORED_SECRETS_ENTRIES) return false;
  return results.every(
    (result) =>
      isObject(result) &&
      hasOnlyKeys(result, ["entryId", "toolId", "outcome"]) &&
      isText(result.entryId, 1, 64) &&
      DISCOVERY_ENTRY_ID_PATTERN.test(result.entryId) &&
      isText(result.toolId, 1, MAX_TOOL_ID_LENGTH) &&
      TOOL_ID_PATTERN.test(result.toolId) &&
      isOneOf(result.outcome, TOOL_SECRETS_OUTCOMES),
  );
}
