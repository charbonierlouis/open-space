import type {
  OAuthClientRegistrar,
  RegistrationResult,
} from "../../application/ports/oauth-client-registrar";
import type { HttpClient } from "../http/http-client";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Enregistrement dynamique du client (RFC 7591) : client public d'application native, adresse de
 * retour 127.0.0.1 de cette connexion, aucune redirection suivie. Aucun texte du service n'est
 * relayé.
 */
export class HttpOAuthClientRegistrar implements OAuthClientRegistrar {
  constructor(private readonly http: HttpClient) {}

  async register(
    endpoint: string,
    redirectUri: string,
    signal: AbortSignal,
  ): Promise<RegistrationResult> {
    const response = await this.http.send(
      {
        url: endpoint,
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client_name: "Open Space",
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
          application_type: "native",
        }),
        followRedirects: false,
      },
      signal,
    );
    if (response.status !== 200 && response.status !== 201) return { ok: false };
    let document: unknown;
    try {
      document = JSON.parse(response.text);
    } catch {
      return { ok: false };
    }
    if (!isRecord(document)) return { ok: false };
    const {
      client_id: clientId,
      client_secret: secret,
      client_secret_expires_at: expires,
    } = document;
    if (typeof clientId !== "string" || clientId === "") return { ok: false };
    return {
      ok: true,
      client: {
        clientId,
        ...(typeof secret === "string" && secret !== "" ? { clientSecret: secret } : {}),
        ...(typeof secret === "string" &&
        secret !== "" &&
        typeof expires === "number" &&
        Number.isFinite(expires) &&
        expires > 0
          ? { clientSecretExpiresAt: expires * 1000 }
          : {}),
      },
    };
  }
}
