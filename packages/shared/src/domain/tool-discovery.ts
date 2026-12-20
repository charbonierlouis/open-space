/**
 * Shared kernel — découverte des outils installés dans Claude (#148), rattachée au contexte
 * « Liaison des outils » (#117), réduite aux PLUGINS par #290 (v27) : les connecteurs MCP viennent
 * désormais de Claude Code lui-même (`claude-connectors.ts`, `connectors.list`), plus d'une copie
 * importée. Le bridge lit EN LECTURE SEULE le registre des plugins installés de Claude Code et n'en
 * envoie au site que des références de plugin (la forme `SessionToolRef` de #117) ; le site les
 * propose à l'import dans les outils de l'entreprise.
 *
 * Uniquement des types et des constantes. Aucun type de ce fichier ne porte de chemin de
 * l'ordinateur (seul le chemin RELATIF au dossier des plugins du bridge passe).
 */

/**
 * Source lue par le bridge : `claude_code_plugins`, registre des plugins installés
 * (`~/.claude/plugins/installed_plugins.json`). Les anciennes sources de connecteurs
 * (`claude_code_user`, `claude_code_project`, `claude_desktop`) ont disparu avec #290.
 */
export type ToolDiscoverySource = "claude_code_plugins";

/** Sources, dans l'ordre d'affichage (et de `tools.discovered.sources`). */
export const TOOL_DISCOVERY_SOURCES = [
  "claude_code_plugins",
] as const satisfies readonly ToolDiscoverySource[];

/**
 * État d'une source après lecture. L'état ne porte jamais d'extrait du fichier (ni message de
 * `JSON.parse`).
 *  - `ok` : lue et comprise (éventuellement sans aucune entrée) ;
 *  - `absent` : fichier introuvable (Claude non installé, aucun plugin) ;
 *  - `unreadable` : fichier présent mais illisible (droits, lien pendant, n'est pas un fichier) ;
 *  - `invalid` : JSON invalide ou forme inattendue ;
 *  - `too_large` : au-delà de la taille maximale lue par le bridge ; rien n'en est lu.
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
 * Motif pour lequel un plugin découvert n'est PAS importable. Une entrée refusée ne transporte pas
 * son chemin : seulement son nom, sa sorte et son motif.
 *  - `outside_plugins_root` : plugin installé hors du dossier des plugins du bridge (une référence de
 *    plugin, #117, est relative à ce dossier) ;
 *  - `too_long` : chemin au-delà de `MAX_TOOL_PATH_LENGTH` ;
 *  - `invalid_entry` : déclaration mal formée (nom sans `@marketplace`, chemin absent…).
 * Les motifs propres aux connecteurs (transport, secret, commande, URL) ont disparu avec #290.
 */
export type DiscoveryRefusal = "outside_plugins_root" | "too_long" | "invalid_entry";

export const DISCOVERY_REFUSALS = [
  "outside_plugins_root",
  "too_long",
  "invalid_entry",
] as const satisfies readonly DiscoveryRefusal[];

/**
 * Identifiant opaque d'une entrée découverte : tiré au hasard par le bridge, jamais dérivé d'un
 * chemin ni d'un nom ; unique dans la réponse (clé d'affichage côté site).
 */
export const DISCOVERY_ENTRY_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Nombre maximal d'entrées dans `tools.discovered` ; au-delà : `truncated: true`. */
export const MAX_DISCOVERED_TOOLS = 200;

/** Nombre maximal d'états de source dans `tools.discovered` ; au-delà : `truncated: true`. */
export const MAX_DISCOVERY_SOURCE_REPORTS = 32;

/**
 * Nombre maximal d'origines d'une entrée découverte ; au-delà, le bridge coupe et positionne
 * `truncated: true`. Au plus `MAX_DISCOVERY_SOURCE_REPORTS`.
 */
export const MAX_DISCOVERED_TOOL_ORIGINS = 32;

/** Longueur maximale de la version d'un plugin découvert (coupée au-delà). */
export const MAX_PLUGIN_VERSION_LENGTH = 64;
