// Contexte « Liaison des outils », sous-domaine « découverte » (#148, réduit aux plugins par #290) :
// ce que l'adapter lit dans le registre des plugins installés de Claude Code, avant toute analyse.
// Valeurs NON fiables.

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
