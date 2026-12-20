import type {
  AuthDiscovery,
  DiscoveredAuthorization,
  McpAuthDiscovery,
} from "../application/ports/mcp-auth-discovery";
import type {
  OAuthClientRegistrar,
  RegistrationResult,
} from "../application/ports/oauth-client-registrar";
import type { OAuthSecrets } from "../application/ports/oauth-secrets";
import type {
  FixedRedirectOpening,
  LoopbackRedirect,
  LoopbackRedirectReceiver,
  RedirectOutcome,
} from "../application/ports/loopback-redirect-receiver";
import { PREREGISTERED_REDIRECT_URI } from "../domain/tools/oauth/preregistered-client";
import type { SystemBrowserOpener } from "../application/ports/system-browser-opener";
import type {
  CodeExchangeRequest,
  RefreshRequest,
  TokenExchanger,
  TokenResult,
} from "../application/ports/token-exchanger";

/** Découverte OAuth conforme d'un connecteur, avec enregistrement dynamique. */
export function oauthDiscovery(
  over: Partial<DiscoveredAuthorization> = {},
): DiscoveredAuthorization {
  return {
    kind: "oauth",
    resource: "https://mcp.slack.example/mcp",
    authorizationServer: {
      issuer: "https://auth.slack.example",
      authorizationEndpoint: "https://auth.slack.example/authorize",
      tokenEndpoint: "https://auth.slack.example/token",
      registrationEndpoint: "https://auth.slack.example/register",
    },
    ...over,
  };
}

export class FakeMcpAuthDiscovery implements McpAuthDiscovery {
  /** Par défaut : le connecteur n'exige pas OAuth. */
  result: AuthDiscovery = { kind: "none" };
  /** Si défini, `discover` lève cette erreur. */
  failure: unknown;
  readonly calls: string[] = [];
  /** Défis instruits par `discoverFromChallenge` (#192) : adresse et `WWW-Authenticate`. */
  readonly challenges: Array<{ url: string; challenge: string | undefined }> = [];

  discover(connector: { url: string }): Promise<AuthDiscovery> {
    this.calls.push(connector.url);
    return this.failure === undefined ? Promise.resolve(this.result) : Promise.reject(this.failure);
  }

  discoverFromChallenge(url: string, challenge: string | undefined): Promise<AuthDiscovery> {
    this.challenges.push({ url, challenge });
    return this.failure === undefined ? Promise.resolve(this.result) : Promise.reject(this.failure);
  }
}

export class FakeOAuthClientRegistrar implements OAuthClientRegistrar {
  result: RegistrationResult = { ok: true, client: { clientId: "client-1" } };
  failure: unknown;
  readonly calls: Array<{ endpoint: string; redirectUri: string }> = [];

  register(endpoint: string, redirectUri: string): Promise<RegistrationResult> {
    this.calls.push({ endpoint, redirectUri });
    return this.failure === undefined ? Promise.resolve(this.result) : Promise.reject(this.failure);
  }
}

/** Retour sur 127.0.0.1 piloté à la main : le test (le navigateur) livre la réponse du service. */
export class FakeLoopbackRedirect implements LoopbackRedirect {
  closed = false;
  waited = false;
  /** `state` que l'adaptateur doit exiger avant de consommer l'usage unique. */
  expectedState: string | undefined;
  private settle: ((outcome: RedirectOutcome) => void) | undefined;
  private delivered: RedirectOutcome | undefined;

  constructor(readonly redirectUri: string) {}

  wait(signal: AbortSignal, expectedState: string): Promise<RedirectOutcome> {
    this.waited = true;
    this.expectedState = expectedState;
    return new Promise((resolve) => {
      this.settle = resolve;
      if (this.delivered) resolve(this.delivered);
      signal.addEventListener("abort", () => resolve({ kind: "aborted" }), { once: true });
    });
  }

  /** Le navigateur est revenu sur l'adresse de retour. */
  deliver(outcome: RedirectOutcome): void {
    this.delivered = outcome;
    this.settle?.(outcome);
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

export class FakeLoopbackRedirectReceiver implements LoopbackRedirectReceiver {
  readonly redirects: FakeLoopbackRedirect[] = [];
  /** Serveurs de retour à adresse fixe (client préenregistré, #286). */
  readonly fixedRedirects: FakeLoopbackRedirect[] = [];
  failure: unknown;
  /** Adresse de retour fixe que ce récepteur ouvre (celle que l'utilisateur déclare). */
  fixedRedirectUri = PREREGISTERED_REDIRECT_URI;
  /** Le port fixe est déjà pris par un autre programme. */
  fixedPortBusy = false;
  /** Le système interdit ce port (plage réservée). */
  fixedPortForbidden = false;

  open(): Promise<LoopbackRedirect> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    const redirect = new FakeLoopbackRedirect(
      `http://127.0.0.1:${50_000 + this.redirects.length}/callback/secret-path-${this.redirects.length}`,
    );
    this.redirects.push(redirect);
    return Promise.resolve(redirect);
  }

  openFixed(): Promise<FixedRedirectOpening> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    if (this.fixedPortBusy) return Promise.resolve({ ok: false, reason: "port_busy" });
    if (this.fixedPortForbidden) return Promise.resolve({ ok: false, reason: "port_forbidden" });
    const redirect = new FakeLoopbackRedirect(this.fixedRedirectUri);
    this.redirects.push(redirect);
    this.fixedRedirects.push(redirect);
    return Promise.resolve({ ok: true, redirect });
  }

  get last(): FakeLoopbackRedirect {
    const redirect = this.redirects.at(-1);
    if (!redirect) throw new Error("aucun serveur de retour ouvert");
    return redirect;
  }
}

export class FakeSystemBrowserOpener implements SystemBrowserOpener {
  readonly opened: string[] = [];
  result: "opened" | "unavailable" = "opened";
  /** Simule l'utilisateur dans la page du service : appelée à chaque ouverture. */
  onOpen: ((url: URL) => void) | undefined;

  open(url: string): Promise<"opened" | "unavailable"> {
    this.opened.push(url);
    if (this.result === "opened") this.onOpen?.(new URL(url));
    return Promise.resolve(this.result);
  }
}

export class FakeTokenExchanger implements TokenExchanger {
  exchangeResult: TokenResult = {
    ok: true,
    tokens: { accessToken: "AT-1", refreshToken: "RT-1", expiresInSeconds: 3_600 },
  };
  refreshResult: TokenResult = {
    ok: true,
    tokens: { accessToken: "AT-2", refreshToken: "RT-2", expiresInSeconds: 3_600 },
  };
  readonly exchanges: CodeExchangeRequest[] = [];
  readonly refreshes: RefreshRequest[] = [];
  /** Si défini, `refresh` attend que le test la résolve (renouvellements concurrents). */
  holdRefresh: Promise<void> | undefined;

  exchangeCode(request: CodeExchangeRequest): Promise<TokenResult> {
    this.exchanges.push(request);
    return Promise.resolve(this.exchangeResult);
  }

  async refresh(request: RefreshRequest): Promise<TokenResult> {
    this.refreshes.push(request);
    if (this.holdRefresh) await this.holdRefresh;
    return this.refreshResult;
  }
}

/** Secrets prévisibles : `state-1`, `verifier-1`/`challenge-1`, puis `-2`… */
export class FakeOAuthSecrets implements OAuthSecrets {
  private count = 0;

  newState(): string {
    this.count += 1;
    return `state-${this.count}`;
  }

  newPkce(): { verifier: string; challenge: string } {
    return { verifier: `verifier-${this.count}`, challenge: `challenge-${this.count}` };
  }
}
