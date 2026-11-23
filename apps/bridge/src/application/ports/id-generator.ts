/** Génération d'identifiants. */
export interface IdGenerator {
  /** Identifiant non devinable d'une demande de permission. */
  newRequestId(): string;
}
