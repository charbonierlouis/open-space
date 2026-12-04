/** Texte UTF-8 d'un contenu (marque BOM retirée) ; un octet invalide devient « � », sans lever. */
export function decodeText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8").decode(bytes);
}

/** JSON indenté s'il est valide ; sinon le texte d'origine, signalé non valide. */
export function prettyJson(text: string): { valid: boolean; text: string } {
  try {
    return { valid: true, text: JSON.stringify(JSON.parse(text), null, 2) };
  } catch {
    return { valid: false, text };
  }
}
