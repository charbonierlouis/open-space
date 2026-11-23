/** Message lisible d'une valeur levée : celui d'une `Error`, sinon la valeur convertie en texte. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
