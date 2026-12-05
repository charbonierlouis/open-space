export interface AppQuitter {
  /** Termine l'application, sans attendre ni redemander. */
  exit(): void;
}
