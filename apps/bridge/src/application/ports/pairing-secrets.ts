/** Secrets d'appairage entre l'app et le bridge. */
export interface PairingSecrets {
  /** Génère un token d'appairage aléatoire. */
  generateToken(): string;
  /**
   * Génère un code d'appairage court : `PAIRING_CODE_LENGTH` caractères de `PAIRING_CODE_ALPHABET`,
   * tirés sans biais, sous forme canonique (sans tiret).
   */
  generatePairingCode(): string;
  /** Comparaison en temps constant de la valeur attendue (token ou code) et de la valeur reçue. */
  matches(expected: string, received: string): boolean;
}
