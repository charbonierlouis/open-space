import type {
  CodeExchangeRequest,
  RefreshRequest,
  TokenExchanger,
  TokenResult,
} from "../../application/ports/token-exchanger";
import type { IssuedTokens } from "../../domain/tools/credential";
import type { HttpClient } from "../http/http-client";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Lit la réponse d'un point d'accès de jetons (RFC 6749 §5.1) ; `undefined` si elle est inutilisable. */
function parseTokens(text: string): IssuedTokens | undefined {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(document)) return undefined;
  const { access_token: access, token_type: type, refresh_token: refresh, scope } = document;
  const expires = document.expires_in;
  if (typeof access !== "string" || access === "") return undefined;
  if (typeof type !== "string" || type.toLowerCase() !== "bearer") return undefined;
  return {
    accessToken: access,
    ...(typeof refresh === "string" && refresh !== "" ? { refreshToken: refresh } : {}),
    ...(typeof expires === "number" && Number.isFinite(expires) && expires > 0
      ? { expiresInSeconds: expires }
      : {}),
    ...(typeof scope === "string" && scope !== "" ? { scope } : {}),
  };
}

/**
 * Échange du code et renouvellement du jeton (formulaire `application/x-www-form-urlencoded`),
 * sans suivre de redirection : ni code, ni vérificateur, ni jeton ne part ailleurs. Aucun corps de
 * réponse ni aucune erreur du service n'est relayé.
 */
export class HttpTokenExchanger implements TokenExchanger {
  constructor(private readonly http: HttpClient) {}

  exchangeCode(request: CodeExchangeRequest, signal: AbortSignal): Promise<TokenResult> {
    return this.post(
      request.tokenEndpoint,
      {
        grant_type: "authorization_code",
        code: request.code,
        code_verifier: request.codeVerifier,
        redirect_uri: request.redirectUri,
        client_id: request.clientId,
        resource: request.resource,
        ...(request.clientSecret === undefined ? {} : { client_secret: request.clientSecret }),
      },
      signal,
    );
  }

  refresh(request: RefreshRequest, signal: AbortSignal): Promise<TokenResult> {
    return this.post(
      request.tokenEndpoint,
      {
        grant_type: "refresh_token",
        refresh_token: request.refreshToken,
        client_id: request.clientId,
        resource: request.resource,
        ...(request.clientSecret === undefined ? {} : { client_secret: request.clientSecret }),
      },
      signal,
    );
  }

  private async post(
    endpoint: string,
    form: Record<string, string>,
    signal: AbortSignal,
  ): Promise<TokenResult> {
    try {
      const response = await this.http.send(
        {
          url: endpoint,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: new URLSearchParams(form).toString(),
          followRedirects: false,
        },
        signal,
      );
      if (response.status === 400 || response.status === 401)
        return { ok: false, reason: "rejected" };
      if (response.status !== 200) return { ok: false, reason: "unavailable" };
      const tokens = parseTokens(response.text);
      return tokens ? { ok: true, tokens } : { ok: false, reason: "unavailable" };
    } catch {
      return { ok: false, reason: "unavailable" };
    }
  }
}
