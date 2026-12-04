import type { ModelAvailability } from "../domain/model-choice";

/**
 * Port vers la vérification des modèles accessibles au compte Claude de l'ordinateur (#125) : le
 * bridge, derrière une couche anti-corruption. La vérification ne coûte aucun jeton.
 */
export interface ModelAvailabilityBridge {
  /** Demande les modèles accessibles ; `false` si rien n'est parti (ordinateur non relié). */
  check(): boolean;
  /**
   * Réponses du bridge ; `unknown` quand la vérification a échoué, que la réponse est illisible ou que la
   * liaison est perdue (rien n'est alors grisé).
   */
  subscribe(listener: (availability: ModelAvailability) => void): () => void;
}
