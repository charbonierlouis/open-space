/** Démarrage à l'ouverture de session du système. */
export interface LoginItems {
  /** Faux là où le système ne le gère pas (Linux). */
  isSupported(): boolean;
  /** État réel côté système (l'utilisateur a pu le changer hors de l'app). */
  isEnabled(): boolean;
  set(enabled: boolean): void;
}
