import type { OAuthCredential } from "../domain/tools/credential";
import { oauthCredential } from "../domain/tools/credential";
import { describeOAuthConnection } from "../domain/tools/oauth/connection-prompt";
import { buildAuthorizationUrl } from "../domain/tools/oauth/authorization-request";
import type { Clock } from "./ports/clock";
import type { LinkDecision, LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";
import type {
  LoopbackRedirect,
  LoopbackRedirectReceiver,
} from "./ports/loopback-redirect-receiver";
import type {
  AuthDiscovery,
  DiscoveredAuthorization,
  McpAuthDiscovery,
} from "./ports/mcp-auth-discovery";
import type { OAuthClientRegistrar, RegistrationResult } from "./ports/oauth-client-registrar";
import type { OAuthSecrets } from "./ports/oauth-secrets";
import type { Scheduler } from "./ports/scheduler";
import type { SystemBrowserOpener } from "./ports/system-browser-opener";
import type { TokenExchanger } from "./ports/token-exchanger";

/** Attente du retour du navigateur : au-delà, la connexion est abandonnée. */
export const OAUTH_BROWSER_TIMEOUT_MS = 5 * 60_000;

/** Un connecteur interrogé est mémorisé quelques minutes : une page ne fait pas répéter les requêtes. */
export const OAUTH_DISCOVERY_CACHE_MS = 5 * 60_000;

/** Nombre de connecteurs dont la découverte est mémorisée : au-delà, les plus anciens sont oubliés. */
export const OAUTH_DISCOVERY_CACHE_MAX_ENTRIES = 32;

const MESSAGES = {
  refusedLocally: "connexion refusée sur l'ordinateur",
  timeout: "délai dépassé : relancez la connexion",
  consentFailed: "la demande n'a pas pu être traitée sur cet ordinateur",
  deniedByService: "connexion refusée chez le service",
  failedAtService: "connexion impossible chez le service",
  unexpectedResponse: "réponse inattendue du service : connexion refusée",
  exchangeRefused: "le service a refusé l'échange du code : relancez la connexion",
  invalidTokens: "réponse invalide du service : connexion refusée",
  browserUnavailable: "impossible d'ouvrir le navigateur de cet ordinateur",
  receiverUnavailable: "impossible de préparer le retour de la connexion sur cet ordinateur",
  abandoned: "connexion abandonnée",
  registrationUnreachable: "connexion impossible chez le service : réessayez",
} as const;

/** Connecteur distant à relier, tel que la liaison l'a inspecté. */
export interface OAuthConnectionRequest {
  /** Clé du coffre (identifiant + empreinte) : sert au cache de découverte. */
  key: string;
  toolId: string;
  name: string;
  /** Origine (déjà vérifiée) de la page qui demande la liaison. */
  origin: string;
  url: string;
  transport: "http" | "sse";
}

/**
 * Issue de la tentative :
 *  - `not_applicable` : pas d'OAuth sur ce connecteur (ou sondage impossible) : parcours d'avant ;
 *  - `no_registration` : OAuth exigé mais le client ne peut pas s'enregistrer seul (clé sur l'ordinateur) ;
 *  - `connected` : identifiant `oauth` obtenu (à ranger par l'appelant) ;
 *  - `failed` : échec, `message` est une phrase du bridge, jamais un secret ni un texte du service.
 */
export type OAuthConnectionOutcome =
  | { kind: "not_applicable" }
  | { kind: "no_registration" }
  | { kind: "connected"; credential: OAuthCredential }
  | { kind: "failed"; message: string };

export interface ConnectToolWithOAuthDeps {
  discovery: McpAuthDiscovery;
  registrar: OAuthClientRegistrar;
  receiver: LoopbackRedirectReceiver;
  browser: SystemBrowserOpener;
  tokens: TokenExchanger;
  secrets: OAuthSecrets;
  consent: LocalConsent;
  clock: Clock;
  scheduler: Scheduler;
  logger: Logger;
}

const failed = (message: string): OAuthConnectionOutcome => ({ kind: "failed", message });

/**
 * Connexion OAuth d'un connecteur distant (#191) : découverte, confirmation locale en un clic,
 * enregistrement du client, PKCE `S256`, page du service dans le navigateur, retour sur 127.0.0.1,
 * échange du code. Produit l'identifiant `oauth` ; ne touche ni au coffre ni à l'autorisation (c'est `LinkTool`).
 * Rien n'est ouvert sans l'accord de l'utilisateur sur l'ordinateur. Ni jeton, ni code, ni `state`,
 * ni chemin de retour dans un message ou un journal.
 */
export class ConnectToolWithOAuth {
  private readonly discoveries = new Map<string, { at: number; result: AuthDiscovery }>();

  constructor(private readonly deps: ConnectToolWithOAuthDeps) {}

  async execute(
    request: OAuthConnectionRequest,
    signal: AbortSignal,
    onConnecting: () => void,
  ): Promise<OAuthConnectionOutcome> {
    const discovered = await this.discover(request, signal);
    if (discovered.kind === "none") return { kind: "not_applicable" };
    if (discovered.kind === "unsupported" || !discovered.authorizationServer.registrationEndpoint) {
      return { kind: "no_registration" };
    }
    const refusal = await this.askConsent(request, discovered, signal);
    if (refusal) return refusal;
    if (signal.aborted) return failed(MESSAGES.abandoned);
    onConnecting();

    let redirect: LoopbackRedirect;
    try {
      redirect = await this.deps.receiver.open();
    } catch (err) {
      this.deps.logger.error(`connexion OAuth : serveur de retour impossible (${errorName(err)})`);
      return failed(MESSAGES.receiverUnavailable);
    }
    try {
      return await this.connect(request, discovered, redirect, signal);
    } finally {
      await redirect.close().catch(() => undefined);
    }
  }

  /** Interroge le connecteur (cache par empreinte) ; un sondage impossible vaut « pas d'OAuth ». */
  private async discover(
    request: OAuthConnectionRequest,
    signal: AbortSignal,
  ): Promise<AuthDiscovery> {
    const { clock, discovery, logger } = this.deps;
    const cached = this.discoveries.get(request.key);
    if (cached && clock.now() - cached.at < OAUTH_DISCOVERY_CACHE_MS) return cached.result;
    try {
      const result = await discovery.discover(
        { url: request.url, transport: request.transport },
        signal,
      );
      this.remember(request.key, result);
      return result;
    } catch (err) {
      logger.error(`connexion OAuth : sondage du connecteur impossible (${errorName(err)})`);
      return { kind: "none" };
    }
  }

  /** Mémorise une découverte ; les entrées échues sont purgées, les plus anciennes évincées. */
  private remember(key: string, result: AuthDiscovery): void {
    const now = this.deps.clock.now();
    for (const [other, entry] of this.discoveries) {
      if (now - entry.at >= OAUTH_DISCOVERY_CACHE_MS) this.discoveries.delete(other);
    }
    this.discoveries.delete(key);
    while (this.discoveries.size >= OAUTH_DISCOVERY_CACHE_MAX_ENTRIES) {
      const oldest = this.discoveries.keys().next().value;
      if (oldest === undefined) break;
      this.discoveries.delete(oldest);
    }
    this.discoveries.set(key, { at: now, result });
  }

  /** Confirmation locale en un clic. `undefined` : accordée. */
  private async askConsent(
    request: OAuthConnectionRequest,
    discovered: DiscoveredAuthorization,
    signal: AbortSignal,
  ): Promise<OAuthConnectionOutcome | undefined> {
    const { consent, logger } = this.deps;
    if (signal.aborted) return failed(MESSAGES.abandoned);
    let decision: LinkDecision;
    try {
      decision = await consent.ask(
        describeOAuthConnection({
          origin: request.origin,
          toolId: request.toolId,
          name: request.name,
          connectorUrl: request.url,
          authorizationServerUrl: discovered.authorizationServer.issuer,
          authorizationEndpointUrl: discovered.authorizationServer.authorizationEndpoint,
        }),
        signal,
      );
    } catch (err) {
      logger.error("connexion OAuth : la demande locale a échoué", err);
      return failed(MESSAGES.consentFailed);
    }
    if (decision.approved) return undefined;
    return failed(decision.reason === "timeout" ? MESSAGES.timeout : MESSAGES.refusedLocally);
  }

  private async connect(
    request: OAuthConnectionRequest,
    discovered: DiscoveredAuthorization,
    redirect: LoopbackRedirect,
    signal: AbortSignal,
  ): Promise<OAuthConnectionOutcome> {
    const { registrar, browser, tokens, secrets, clock, scheduler, logger } = this.deps;
    const server = discovered.authorizationServer;

    let registration: RegistrationResult;
    try {
      registration = await registrar.register(
        server.registrationEndpoint!,
        redirect.redirectUri,
        signal,
      );
    } catch (err) {
      logger.error(`connexion OAuth : enregistrement impossible (${errorName(err)})`);
      return failed(MESSAGES.registrationUnreachable);
    }
    // Enregistrement refusé : le service ne permet pas la connexion automatique (clé sur l'ordinateur).
    if (!registration.ok) return { kind: "no_registration" };
    const { client } = registration;

    const state = secrets.newState();
    const pkce = secrets.newPkce();
    const authorizationUrl = buildAuthorizationUrl({
      authorizationEndpoint: server.authorizationEndpoint,
      clientId: client.clientId,
      redirectUri: redirect.redirectUri,
      state,
      codeChallenge: pkce.challenge,
      resource: request.url,
      ...(discovered.scope === undefined ? {} : { scope: discovered.scope }),
    });

    // Le délai et l'arrêt du bridge interrompent l'attente, donc ferment le serveur de retour.
    const waiting = new AbortController();
    const stop = () => waiting.abort();
    let timedOut = false;
    const cancelTimer = scheduler.schedule(OAUTH_BROWSER_TIMEOUT_MS, () => {
      timedOut = true;
      waiting.abort();
    });
    signal.addEventListener("abort", stop, { once: true });
    try {
      const callback = redirect.wait(waiting.signal);
      if ((await browser.open(authorizationUrl)) === "unavailable") {
        return failed(MESSAGES.browserUnavailable);
      }
      const outcome = await callback;
      if (timedOut) return failed(MESSAGES.timeout);
      if (outcome.kind === "aborted") return failed(MESSAGES.abandoned);
      // `state` d'abord : une erreur ne vaut que si elle vient bien de CETTE connexion.
      if (outcome.state !== state) return failed(MESSAGES.unexpectedResponse);
      if (outcome.error !== undefined) {
        return failed(
          outcome.error === "access_denied" ? MESSAGES.deniedByService : MESSAGES.failedAtService,
        );
      }
      if (outcome.code === undefined || outcome.code === "") {
        return failed(MESSAGES.unexpectedResponse);
      }
      const exchanged = await tokens.exchangeCode(
        {
          tokenEndpoint: server.tokenEndpoint,
          clientId: client.clientId,
          ...(client.clientSecret === undefined ? {} : { clientSecret: client.clientSecret }),
          code: outcome.code,
          codeVerifier: pkce.verifier,
          redirectUri: redirect.redirectUri,
          resource: request.url,
        },
        signal,
      );
      if (!exchanged.ok) return failed(MESSAGES.exchangeRefused);
      const credential = oauthCredential({
        token: exchanged.tokens,
        now: clock.now(),
        resource: request.url,
        authorizationServer: { issuer: server.issuer, tokenEndpoint: server.tokenEndpoint },
        client,
      });
      return credential.ok
        ? { kind: "connected", credential: credential.credential }
        : failed(MESSAGES.invalidTokens);
    } finally {
      cancelTimer();
      signal.removeEventListener("abort", stop);
      waiting.abort();
    }
  }
}

/** Nom de l'erreur seulement : son message pourrait reprendre une adresse ou un secret. */
function errorName(err: unknown): string {
  return err instanceof Error ? err.name : "erreur";
}
