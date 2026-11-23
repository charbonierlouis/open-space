/** Secrets d'appairage entre l'app et le bridge. */
export interface PairingSecrets {
  /** Génère un token d'appairage aléatoire. */
  generateToken(): string;
  /** Comparaison en temps constant du token attendu et du token reçu. */
  matches(expected: string, received: string): boolean;
}
