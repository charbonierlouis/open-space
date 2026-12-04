/** Empreinte cryptographique (SHA-256 en production, `node:crypto` en infrastructure). */
export interface Hasher {
  /** SHA-256 du texte (UTF-8), en hexadécimal minuscule. */
  sha256Hex(text: string): string;
}
