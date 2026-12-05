/** Texte d'une erreur de type inconnu. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
