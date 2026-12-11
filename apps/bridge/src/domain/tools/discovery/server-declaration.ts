// Contexte « Liaison des outils », sous-domaine « découverte » (#148) : ce que les adapters lisent
// dans les fichiers de configuration de Claude (Claude Code, Claude Desktop), avant toute analyse.
// Valeurs NON fiables, et les VALEURS de `env` et `headers` sont des secrets : elles restent dans la
// mémoire du bridge (jamais le protocole, jamais le journal).

/**
 * Déclaration brute d'un serveur MCP (`mcpServers.<nom>`). Les adapters ne gardent que les champs
 * connus, du bon type ; `malformed` signale un champ connu du mauvais type (`command` non textuel,
 * `args` qui n'est pas une liste de textes…), sans en garder la valeur.
 */
export interface ServerDeclaration {
  /** Clé du serveur dans `mcpServers` (texte libre : les noms de Claude Desktop ont des espaces). */
  name: string;
  /** `type` tel qu'écrit (`stdio`, `http`, `streamable-http`, `sse`, `ws`, `sdk`…). */
  type?: string;
  command?: string;
  args?: string[];
  url?: string;
  /** Variables d'environnement : secrètes, mises à part, jamais envoyées. */
  env?: Record<string, string>;
  /** En-têtes : secrets, mis à part, jamais envoyés. */
  headers?: Record<string, string>;
  /** `headersHelper` présent : les en-têtes sont produits par une commande (jamais exécutée). */
  hasHeadersHelper?: boolean;
  malformed?: boolean;
}

/**
 * Installation d'un plugin du registre des plugins installés de Claude Code. `installPath` est un
 * chemin de l'ordinateur : il ne quitte jamais le bridge (le plugin n'est désigné que par
 * `nom@marketplace` et sa version).
 */
export interface PluginInstall {
  /** `nom@marketplace`, clé du registre. */
  plugin: string;
  version?: string;
  installPath?: string;
}
