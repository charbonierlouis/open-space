/** Client enregistré chez le serveur d'autorisation (RFC 7591), public (`token_endpoint_auth_method: "none"`). */
export interface RegisteredClient {
  clientId: string;
  clientSecret?: string;
  /** Epoch ms ; absent = sans échéance. */
  clientSecretExpiresAt?: number;
}

export type RegistrationResult = { ok: true; client: RegisteredClient } | { ok: false };

/** Enregistrement dynamique du client (RFC 7591), avec l'adresse de retour 127.0.0.1 de cette connexion. */
export interface OAuthClientRegistrar {
  register(endpoint: string, redirectUri: string, signal: AbortSignal): Promise<RegistrationResult>;
}
