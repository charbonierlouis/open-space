/** Horloge : le cœur ne lit jamais `Date.now()` directement. */
export interface Clock {
  /** Instant courant, en millisecondes depuis l'epoch. */
  now(): number;
}
