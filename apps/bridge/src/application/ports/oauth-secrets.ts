/** Aléa de la connexion : `state` (anti-rejeu) et couple PKCE `S256`. */
export interface OAuthSecrets {
  newState(): string;
  /** `challenge` = base64url(SHA-256(`verifier`)). */
  newPkce(): { verifier: string; challenge: string };
}
