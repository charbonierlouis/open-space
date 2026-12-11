import type { IssuedTokens } from "../../domain/tools/credential";

export interface CodeExchangeRequest {
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  /** Ressource visée (RFC 8707). */
  resource: string;
}

export interface RefreshRequest {
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  resource: string;
}

/** `rejected` : refus du service (jeton révoqué…) ; `unavailable` : service injoignable ou réponse illisible. */
export type TokenResult =
  { ok: true; tokens: IssuedTokens } | { ok: false; reason: "rejected" | "unavailable" };

/** Échange du code d'autorisation puis renouvellement du jeton, auprès du point d'accès du service. */
export interface TokenExchanger {
  exchangeCode(request: CodeExchangeRequest, signal: AbortSignal): Promise<TokenResult>;
  refresh(request: RefreshRequest, signal: AbortSignal): Promise<TokenResult>;
}
