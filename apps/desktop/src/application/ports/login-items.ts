/** Démarrage à l'ouverture de session du système. */
export interface LoginItems {
  /** Faux là où le système ne le gère pas (Linux). */
  isSupported(): boolean;
  set(enabled: boolean): void;
}
