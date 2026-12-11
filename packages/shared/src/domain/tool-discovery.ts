/**
 * Shared kernel — découverte des outils installés dans Claude (#148), rattachée au contexte
 * « Liaison des outils » (#117). Le bridge lit EN LECTURE SEULE les configurations de Claude Code et
 * de Claude Desktop de l'ordinateur et n'en envoie au site que des références sans secret (la forme
 * `SessionToolRef` de #117) ; le site les propose à l'import dans les outils de l'entreprise.
 *
 * Uniquement des types et des constantes. Aucun type de ce fichier ne porte de secret ni de chemin
 * de l'ordinateur : ni valeur, ni nom de variable d'environnement ou d'en-tête, ni chemin de fichier
 * de configuration ou de projet (seul le NOM d'un projet passe).
 */

/**
 * Source de configuration lue par le bridge :
 *  - `claude_code_user` : `mcpServers` de `~/.claude.json` (ou `$CLAUDE_CONFIG_DIR/.claude.json`) ;
 *  - `claude_code_project` : `projects.<chemin>.mcpServers` de ce même fichier, et `.mcp.json` à la
 *    racine de chaque projet connu du bridge (`projects.list`) ;
 *  - `claude_code_plugins` : registre des plugins installés (`~/.claude/plugins/installed_plugins.json`) ;
 *  - `claude_desktop` : `mcpServers` de `claude_desktop_config.json` (macOS, Windows ; sous Linux,
 *    sans application officielle, la source est le plus souvent `absent`).
 * Les connecteurs du compte claude.ai n'ont aucune trace locale fiable : ce n'est pas une source.
 */
export type ToolDiscoverySource =
  "claude_code_user" | "claude_code_project" | "claude_code_plugins" | "claude_desktop";

/** Sources, dans l'ordre d'affichage (et de `tools.discovered.sources`). */
export const TOOL_DISCOVERY_SOURCES = [
  "claude_code_user",
  "claude_code_project",
  "claude_code_plugins",
  "claude_desktop",
] as const satisfies readonly ToolDiscoverySource[];

/**
 * État d'une source après lecture. Une source en échec n'empêche jamais la lecture des autres, et
 * l'état ne porte jamais d'extrait du fichier (ni message de `JSON.parse`).
 *  - `ok` : lue et comprise (éventuellement sans aucune entrée) ;
 *  - `absent` : fichier introuvable (Claude non installé, aucun plugin, Linux sans Claude Desktop) ;
 *  - `unreadable` : fichier présent mais illisible (droits, lien pendant, n'est pas un fichier) ;
 *  - `invalid` : JSON invalide ou forme inattendue ;
 *  - `too_large` : au-delà de la taille maximale lue par le bridge (`~/.claude.json` peut être
 *    volumineux) ; rien n'en est lu.
 */
export type DiscoverySourceState = "ok" | "absent" | "unreadable" | "invalid" | "too_large";

export const DISCOVERY_SOURCE_STATES = [
  "ok",
  "absent",
  "unreadable",
  "invalid",
  "too_large",
] as const satisfies readonly DiscoverySourceState[];

/**
 * Motif pour lequel une entrée découverte n'est PAS importable. Une entrée refusée ne transporte ni
 * sa commande, ni son URL, ni son chemin (ils peuvent contenir le secret ou une donnée personnelle) :
 * seulement son nom, sa sorte et son motif.
 *  - `unsupported_transport` : transport hors `TOOL_TRANSPORTS` (`ws`, inconnu) ; les serveurs `sdk`
 *    (internes à une application) ne sont pas listés du tout ;
 *  - `headers_helper` : en-têtes produits par une commande (`headersHelper`) : c'est une exécution de
 *    commande, pas un secret à ranger ;
 *  - `secret_in_args` : secret visible dans la commande ou ses arguments (`SECRET_IN_COMMAND`) ;
 *  - `shell_metacharacter` : métacaractère de shell (`SHELL_METACHARACTERS`), y compris une référence
 *    d'environnement `${VAR}` (jamais expansée par le bridge) ou `${CLAUDE_PLUGIN_ROOT}` ;
 *  - `unsupported_argument` : argument impossible à représenter sans ambiguïté (espace, guillemet,
 *    barre oblique inverse : `COMMAND_QUOTING_CHARACTERS`, `COMMAND_ARGUMENT_SEPARATOR`) ou caractère
 *    de contrôle ;
 *  - `unsupported_program` : le programme n'est pas un nom nu (`STDIO_PROGRAM_PATTERN`), par exemple
 *    un chemin absolu vers `node` ;
 *  - `invalid_url` : URL illisible, ni `https:` ni `http:` vers `LOCAL_TOOL_HOSTS` ;
 *  - `outside_plugins_root` : plugin installé hors du dossier des plugins du bridge (une référence de
 *    plugin, #117, est relative à ce dossier) ;
 *  - `too_long` : commande, URL ou chemin au-delà des bornes de `tools.ts` ;
 *  - `invalid_entry` : déclaration mal formée (ni commande ni URL, champs du mauvais type…).
 */
export type DiscoveryRefusal =
  | "unsupported_transport"
  | "headers_helper"
  | "secret_in_args"
  | "shell_metacharacter"
  | "unsupported_argument"
  | "unsupported_program"
  | "invalid_url"
  | "outside_plugins_root"
  | "too_long"
  | "invalid_entry";

export const DISCOVERY_REFUSALS = [
  "unsupported_transport",
  "headers_helper",
  "secret_in_args",
  "shell_metacharacter",
  "unsupported_argument",
  "unsupported_program",
  "invalid_url",
  "outside_plugins_root",
  "too_long",
  "invalid_entry",
] as const satisfies readonly DiscoveryRefusal[];

/**
 * Issue du rangement des secrets d'une entrée dans le coffre local (`tools.store_secrets`), sans
 * aucune valeur :
 *  - `stored` : secrets relus dans la source et rangés pour cet outil ;
 *  - `no_secrets` : l'entrée n'a aucun secret ; rien n'est rangé ;
 *  - `unknown_entry` : `entryId` inconnu du bridge (jamais émis, ou bridge redémarré) ;
 *  - `expired` : correspondance expirée (`DISCOVERY_ENTRY_TTL_MS`) : relancer la découverte ;
 *  - `source_changed` : relue, l'entrée a disparu ou sa référence a changé depuis la découverte ;
 *  - `not_importable` : l'entrée était refusée (motif `DiscoveryRefusal`) ;
 *  - `invalid_tool_id` : `toolId` hors `TOOL_ID_PATTERN` ou `BROWSER_TOOL_ID` ;
 *  - `failed` : écriture du coffre impossible (sans détail).
 */
export type ToolSecretsOutcome =
  | "stored"
  | "no_secrets"
  | "unknown_entry"
  | "expired"
  | "source_changed"
  | "not_importable"
  | "invalid_tool_id"
  | "failed";

export const TOOL_SECRETS_OUTCOMES = [
  "stored",
  "no_secrets",
  "unknown_entry",
  "expired",
  "source_changed",
  "not_importable",
  "invalid_tool_id",
  "failed",
] as const satisfies readonly ToolSecretsOutcome[];

/**
 * Identifiant opaque d'une entrée découverte : tiré au hasard par le bridge (au moins 128 bits,
 * base64url), jamais dérivé d'un chemin ni d'un nom. Le site le renvoie tel quel.
 */
export const DISCOVERY_ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Durée de vie des correspondances `entryId` → source gardées en mémoire par le bridge : au-delà,
 * `tools.store_secrets` rend `expired` pour cette entrée.
 */
export const DISCOVERY_ENTRY_TTL_MS = 15 * 60_000;

/** Nombre maximal d'entrées dans `tools.discovered` ; au-delà : `truncated: true`. */
export const MAX_DISCOVERED_TOOLS = 200;

/**
 * Nombre maximal d'états de source dans `tools.discovered` (un par source, plus un par `.mcp.json`
 * de projet en échec) ; au-delà : `truncated: true`.
 */
export const MAX_DISCOVERY_SOURCE_REPORTS = 32;

/**
 * Nombre maximal d'origines d'une entrée découverte (sources où la même référence a été trouvée) ;
 * au-delà, le bridge coupe et positionne `truncated: true`. Au plus `MAX_DISCOVERY_SOURCE_REPORTS`.
 */
export const MAX_DISCOVERED_TOOL_ORIGINS = 32;

/** Plafond du nombre de secrets détectés annoncé pour une entrée (au-delà, le bridge annonce ce plafond). */
export const MAX_DISCOVERED_SECRET_COUNT = 99;

/** Longueur maximale de la version d'un plugin découvert (coupée au-delà). */
export const MAX_PLUGIN_VERSION_LENGTH = 64;

/**
 * Nombre maximal de couples dans `tools.store_secrets` : l'import ne vise que les outils de
 * l'entreprise (au plus `MAX_COMPANY_TOOLS`).
 */
export const MAX_STORED_SECRETS_ENTRIES = 50;

/** Forme de `tools.store_secrets.requestId`, renvoyé tel quel dans `tools.secrets_stored`. */
export const TOOL_SECRETS_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
