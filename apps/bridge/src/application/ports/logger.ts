/** Journal du bridge (console par défaut) : le cœur n'utilise jamais `console` directement. */
export interface Logger {
  /** Une ligne d'information (journal d'événements). */
  info(line: string): void;
  /** Un message d'erreur non fatal, avec sa cause éventuelle (la trace n'est pas perdue). */
  error(message: string, cause?: unknown): void;
}
