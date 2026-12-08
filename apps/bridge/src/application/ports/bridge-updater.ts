/** Résultat de la préparation d'une mise à jour (recherche puis téléchargement). */
export type UpdatePreparation =
  | { kind: "up_to_date" }
  /** Téléchargée : prête à être installée (`version` : semver `X.Y.Z`). */
  | { kind: "ready"; version: string }
  | { kind: "failed" };

/**
 * Programme de mise à jour de l'assistant, fourni par la coque de bureau (absent en ligne de
 * commande). Deux temps, pour que la règle « pas de redémarrage pendant qu'un agent travaille »
 * s'applique avant le téléchargement et avant l'installation.
 */
export interface BridgeUpdater {
  /** Cherche puis télécharge une mise à jour ; `onProgress` reçoit un pourcentage (0 à 100). */
  prepare(onProgress: (percent: number) => void): Promise<UpdatePreparation>;
  /** Installe la mise à jour préparée et redémarre l'application (le processus ne revient pas). */
  install(): Promise<void>;
}
