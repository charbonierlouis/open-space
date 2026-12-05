/** Une seule instance de la coque à la fois. */
export interface SingleInstance {
  /** Prend le verrou ; faux si une autre instance tourne déjà. */
  acquire(): boolean;
  /** Appelé quand l'utilisateur lance une seconde instance (qui se ferme aussitôt). */
  onSecondInstance(listener: () => void): void;
}
