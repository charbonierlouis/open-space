import { describe, expect, it, vi } from "vitest";
import { FakeClock } from "../testing/fake-clock";
import { FakeLogger } from "../testing/fake-logger";
import {
  FakeLoopbackRedirectReceiver,
  FakeMcpAuthDiscovery,
  FakeOAuthClientRegistrar,
  FakeOAuthSecrets,
  FakeSystemBrowserOpener,
  FakeTokenExchanger,
  oauthDiscovery,
} from "../testing/fake-oauth-ports";
import { FakeCredentialStore, FakeLocalConsent } from "../testing/fake-tool-ports";
import { ManualScheduler } from "../testing/manual-scheduler";
import {
  ConnectToolWithOAuth,
  OAUTH_BROWSER_TIMEOUT_MS,
  OAUTH_DISCOVERY_CACHE_MAX_ENTRIES,
  OAUTH_DISCOVERY_CACHE_MS,
  type OAuthConnectionOutcome,
} from "./connect-tool-with-oauth";
import {
  PREREGISTERED_REDIRECT_PORT,
  PREREGISTERED_REDIRECT_URI,
} from "../domain/tools/oauth/preregistered-client";

const REQUEST = {
  key: "slack@abc",
  toolId: "slack",
  name: "Slack",
  origin: "https://app.example",
  url: "https://mcp.slack.example/mcp",
  transport: "http" as const,
};

function setup() {
  const discovery = new FakeMcpAuthDiscovery();
  discovery.result = oauthDiscovery();
  const registrar = new FakeOAuthClientRegistrar();
  const receiver = new FakeLoopbackRedirectReceiver();
  const browser = new FakeSystemBrowserOpener();
  const tokens = new FakeTokenExchanger();
  const consent = new FakeLocalConsent();
  const credentials = new FakeCredentialStore();
  const clock = new FakeClock(5_000);
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const useCase = new ConnectToolWithOAuth({
    discovery,
    registrar,
    receiver,
    browser,
    tokens,
    secrets: new FakeOAuthSecrets(),
    consent,
    credentials,
    clock,
    scheduler,
    logger,
  });
  const controller = new AbortController();
  const connecting = vi.fn();
  const run = (request = REQUEST) => useCase.execute(request, controller.signal, connecting);
  /** L'utilisateur se connecte chez le service : le navigateur revient avec le `state` reçu. */
  const userSignsIn = (override: { code?: string; state?: string; error?: string } = {}) => {
    browser.onOpen = (url) => {
      receiver.last.deliver({
        kind: "callback",
        code: "CODE-1",
        state: url.searchParams.get("state") ?? "",
        ...override,
      });
    };
  };
  return {
    discovery,
    registrar,
    receiver,
    browser,
    tokens,
    consent,
    credentials,
    clock,
    scheduler,
    logger,
    controller,
    connecting,
    run,
    userSignsIn,
    useCase,
  };
}

const failed = (outcome: OAuthConnectionOutcome): string => {
  if (outcome.kind !== "failed") throw new Error(`attendu : failed, reçu ${outcome.kind}`);
  return outcome.message;
};

describe("ConnectToolWithOAuth : parcours nominal", () => {
  it("confirmation locale, navigateur, retour, échange, identifiant oauth", async () => {
    const s = setup();
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    // Rien n'est ouvert avant l'accord local.
    expect(s.browser.opened).toEqual([]);
    expect(s.receiver.redirects).toEqual([]);
    expect(s.consent.asked[0]).toMatchObject({
      title: "Ouvrir la connexion à mcp.slack.example ?",
      collects: "none",
    });
    s.consent.answer({ approved: true });

    const outcome = await pending;
    expect(s.connecting).toHaveBeenCalledTimes(1);
    expect(s.registrar.calls).toEqual([
      { endpoint: "https://auth.slack.example/register", redirectUri: s.receiver.last.redirectUri },
    ]);
    const url = new URL(s.browser.opened[0]!);
    expect(url.origin + url.pathname).toBe("https://auth.slack.example/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "client-1",
      redirect_uri: s.receiver.last.redirectUri,
      state: "state-1",
      code_challenge: "challenge-1",
      code_challenge_method: "S256",
      resource: "https://mcp.slack.example/mcp",
    });
    expect(s.tokens.exchanges).toEqual([
      {
        tokenEndpoint: "https://auth.slack.example/token",
        clientId: "client-1",
        code: "CODE-1",
        codeVerifier: "verifier-1",
        redirectUri: s.receiver.last.redirectUri,
        resource: "https://mcp.slack.example/mcp",
      },
    ]);
    expect(outcome).toEqual({
      kind: "connected",
      credential: {
        kind: "oauth",
        accessToken: "AT-1",
        refreshToken: "RT-1",
        expiresAt: 5_000 + 3_600_000,
        resource: "https://mcp.slack.example/mcp",
        authorizationServer: {
          issuer: "https://auth.slack.example",
          tokenEndpoint: "https://auth.slack.example/token",
        },
        client: { clientId: "client-1" },
      },
    });
    expect(s.receiver.last.closed).toBe(true);
  });

  it("la phase navigateur est annoncée seulement après l'accord local", async () => {
    const s = setup();
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.connecting).not.toHaveBeenCalled();
    s.consent.answer({ approved: true });
    await pending;
    expect(s.connecting).toHaveBeenCalledTimes(1);
  });

  it("la portée annoncée par le connecteur est demandée", async () => {
    const s = setup();
    s.discovery.result = oauthDiscovery({ scope: "read write" });
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true });
    await pending;
    expect(new URL(s.browser.opened[0]!).searchParams.get("scope")).toBe("read write");
  });

  it("serveur d'autorisation d'un autre domaine : la demande locale le nomme", async () => {
    const s = setup();
    s.discovery.result = oauthDiscovery({
      authorizationServer: {
        issuer: "https://login.autre.example",
        authorizationEndpoint: "https://login.autre.example/authorize",
        tokenEndpoint: "https://login.autre.example/token",
        registrationEndpoint: "https://login.autre.example/register",
      },
    });
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.consent.asked[0]!.lines.join("\n")).toContain("login.autre.example");
    s.consent.answer({ approved: false });
    await pending;
  });
});

describe("ConnectToolWithOAuth : sans OAuth", () => {
  it("connecteur qui n'exige pas OAuth : not_applicable, aucune demande", async () => {
    const s = setup();
    s.discovery.result = { kind: "none" };
    expect(await s.run()).toEqual({ kind: "not_applicable" });
    expect(s.consent.asked).toHaveLength(0);
    expect(s.browser.opened).toEqual([]);
  });

  it("découverte en échec : not_applicable, cause journalisée sans l'adresse du serveur", async () => {
    const s = setup();
    s.discovery.failure = new Error("ECONNRESET https://secret.example");
    expect(await s.run()).toEqual({ kind: "not_applicable" });
    expect(s.logger.errors).toHaveLength(1);
    expect(s.logger.errors[0]).not.toContain("secret.example");
  });

  it("erreur réseau ou délai pendant l'enregistrement : « réessayez », cause journalisée", async () => {
    const s = setup();
    s.registrar.failure = new Error("boom");
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true });
    expect(failed(await pending)).toBe("connexion impossible chez le service : réessayez");
    expect(s.logger.errors).toHaveLength(1);
  });
});

describe("ConnectToolWithOAuth : confirmation locale", () => {
  it("refusée : aucun serveur de retour, aucun navigateur", async () => {
    const s = setup();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: false });
    expect(failed(await pending)).toBe("connexion refusée sur l'ordinateur");
    expect(s.browser.opened).toEqual([]);
    expect(s.receiver.redirects).toEqual([]);
    expect(s.registrar.calls).toEqual([]);
    expect(s.connecting).not.toHaveBeenCalled();
  });

  it("expirée (délai de la demande) : message de délai, aucun navigateur", async () => {
    const s = setup();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: false, reason: "timeout" });
    expect(failed(await pending)).toBe("délai dépassé : relancez la connexion");
    expect(s.browser.opened).toEqual([]);
  });

  it("l'affichage de la demande échoue : échec, cause journalisée, aucun navigateur", async () => {
    const s = setup();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.fail(new Error("terminal fermé"));
    expect(failed(await pending)).toMatch(/cet ordinateur/);
    expect(s.logger.errors).toHaveLength(1);
    expect(s.browser.opened).toEqual([]);
  });
});

describe("ConnectToolWithOAuth : retour du navigateur", () => {
  async function approved(s: ReturnType<typeof setup>) {
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true });
    return pending;
  }

  it("state différent : refus, aucun échange de code", async () => {
    const s = setup();
    s.userSignsIn({ state: "state-autre" });
    expect(failed(await approved(s))).toMatch(/refus/);
    expect(s.tokens.exchanges).toEqual([]);
    expect(s.receiver.last.closed).toBe(true);
  });

  it("state absent : refus", async () => {
    const s = setup();
    s.browser.onOpen = () => s.receiver.last.deliver({ kind: "callback", code: "CODE-1" });
    expect(failed(await approved(s))).toMatch(/refus/);
    expect(s.tokens.exchanges).toEqual([]);
  });

  it("error sans le bon state : refus, jamais « refusée chez le service »", async () => {
    const s = setup();
    s.browser.onOpen = () =>
      s.receiver.last.deliver({ kind: "callback", error: "access_denied", state: "autre" });
    const message = failed(await approved(s));
    expect(message).toBe("réponse inattendue du service : connexion refusée");
  });

  it("error=access_denied : « connexion refusée chez le service »", async () => {
    const s = setup();
    s.userSignsIn({ error: "access_denied", code: undefined });
    expect(failed(await approved(s))).toBe("connexion refusée chez le service");
    expect(s.tokens.exchanges).toEqual([]);
  });

  it("autre erreur du service : message fixe, jamais le texte reçu", async () => {
    const s = setup();
    s.userSignsIn({ error: "server_error SECRET-TEXTE", code: undefined });
    const message = failed(await approved(s));
    expect(message).toMatch(/service/);
    expect(message).not.toContain("SECRET-TEXTE");
  });

  it("ni code ni erreur : refus", async () => {
    const s = setup();
    s.browser.onOpen = (url) =>
      s.receiver.last.deliver({ kind: "callback", state: url.searchParams.get("state")! });
    expect(failed(await approved(s))).toMatch(/refus/);
  });

  it("pas de retour en 5 minutes : « délai dépassé : relancez la connexion », serveur fermé", async () => {
    const s = setup();
    const pending = approved(s);
    await vi.waitFor(() => expect(s.browser.opened).toHaveLength(1));
    expect(s.scheduler.pendingDelays).toEqual([OAUTH_BROWSER_TIMEOUT_MS]);
    expect(OAUTH_BROWSER_TIMEOUT_MS).toBe(5 * 60_000);
    s.scheduler.fireAll();
    expect(failed(await pending)).toBe("délai dépassé : relancez la connexion");
    expect(s.receiver.last.closed).toBe(true);
    expect(s.tokens.exchanges).toEqual([]);
  });

  it("le délai est annulé dès le retour", async () => {
    const s = setup();
    s.userSignsIn();
    await approved(s);
    expect(s.scheduler.pendingDelays).toEqual([]);
  });

  it("arrêt du bridge pendant l'attente : abandon, serveur fermé", async () => {
    const s = setup();
    const pending = approved(s);
    await vi.waitFor(() => expect(s.browser.opened).toHaveLength(1));
    s.controller.abort();
    expect(failed(await pending)).toMatch(/abandonn/);
    expect(s.receiver.last.closed).toBe(true);
    expect(s.tokens.exchanges).toEqual([]);
  });

  it("arrêt du bridge pendant la demande locale : aucun navigateur", async () => {
    const s = setup();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.controller.abort();
    expect(failed(await pending)).toBeTruthy();
    expect(s.browser.opened).toEqual([]);
    expect(s.receiver.redirects).toEqual([]);
  });

  it("navigateur introuvable : échec explicite, serveur fermé", async () => {
    const s = setup();
    s.browser.result = "unavailable";
    expect(failed(await approved(s))).toMatch(/navigateur/);
    expect(s.receiver.last.closed).toBe(true);
    expect(s.scheduler.pendingDelays).toEqual([]);
  });

  it("serveur de retour impossible à ouvrir : échec, aucun navigateur", async () => {
    const s = setup();
    s.receiver.failure = new Error("EADDRINUSE");
    expect(failed(await approved(s))).toMatch(/retour/);
    expect(s.browser.opened).toEqual([]);
    expect(s.logger.errors).toHaveLength(1);
  });

  it("code refusé par le service : échec, ni le code ni le vérificateur dans le message", async () => {
    const s = setup();
    s.userSignsIn();
    s.tokens.exchangeResult = { ok: false, reason: "rejected" };
    const message = failed(await approved(s));
    expect(message).not.toContain("CODE-1");
    expect(message).not.toContain("verifier");
    expect(s.receiver.last.closed).toBe(true);
  });

  it("jeton inutilisable (caractère de contrôle) : échec sans le citer", async () => {
    const s = setup();
    s.userSignsIn();
    s.tokens.exchangeResult = { ok: true, tokens: { accessToken: "AT\r\nX: 1" } };
    const message = failed(await approved(s));
    expect(message).not.toContain("X: 1");
  });

  it("aucun jeton, code, state ni chemin de retour dans le journal", async () => {
    const s = setup();
    s.userSignsIn();
    await approved(s);
    s.discovery.failure = new Error("boom");
    const lines = JSON.stringify([s.logger.infos, s.logger.errors]);
    for (const secret of ["AT-1", "RT-1", "CODE-1", "state-1", "verifier-1", "secret-path"]) {
      expect(lines).not.toContain(secret);
    }
  });
});

describe("ConnectToolWithOAuth : découverte mise en cache", () => {
  it("une seconde demande dans les 5 minutes ne réinterroge pas le connecteur", async () => {
    const s = setup();
    s.discovery.result = { kind: "none" };
    await s.run();
    s.clock.advance(OAUTH_DISCOVERY_CACHE_MS - 1);
    await s.run();
    expect(s.discovery.calls).toHaveLength(1);
    s.clock.advance(2);
    await s.run();
    expect(s.discovery.calls).toHaveLength(2);
  });

  it("une découverte en échec n'est pas mise en cache", async () => {
    const s = setup();
    s.discovery.failure = new Error("réseau");
    await s.run();
    await s.run();
    expect(s.discovery.calls).toHaveLength(2);
  });

  it("le cache est par empreinte : une autre clé interroge de nouveau", async () => {
    const s = setup();
    s.discovery.result = { kind: "none" };
    await s.run();
    await s.run({ ...REQUEST, key: "slack@autre" });
    expect(s.discovery.calls).toHaveLength(2);
  });
});

describe("ConnectToolWithOAuth : demande locale et cache", () => {
  it("la demande nomme aussi l'hôte de authorization_endpoint s'il diffère de l'émetteur", async () => {
    const s = setup();
    s.discovery.result = oauthDiscovery({
      authorizationServer: {
        issuer: "https://auth.slack.example",
        authorizationEndpoint: "https://login.piege.example/authorize",
        tokenEndpoint: "https://auth.slack.example/token",
        registrationEndpoint: "https://auth.slack.example/register",
      },
    });
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.consent.asked[0]!.lines.join("\n")).toContain("login.piege.example");
    s.consent.answer({ approved: false });
    await pending;
  });

  it("le cache de découverte est borné : les plus anciennes entrées sont oubliées", async () => {
    const s = setup();
    s.discovery.result = { kind: "none" };
    for (let i = 0; i < OAUTH_DISCOVERY_CACHE_MAX_ENTRIES + 1; i += 1) {
      await s.run({ ...REQUEST, key: `outil-${i}@x` });
    }
    const before = s.discovery.calls.length;
    await s.run({ ...REQUEST, key: "outil-0@x" });
    expect(s.discovery.calls.length).toBe(before + 1);
    await s.run({ ...REQUEST, key: `outil-${OAUTH_DISCOVERY_CACHE_MAX_ENTRIES}@x` });
    expect(s.discovery.calls.length).toBe(before + 1);
  });
});

const FIGMA_CLIENT = { clientId: "figma-client-id", clientSecret: "figma-client-secret" };
const noRegistration = () =>
  oauthDiscovery({
    authorizationServer: {
      issuer: "https://auth.slack.example",
      authorizationEndpoint: "https://auth.slack.example/authorize",
      tokenEndpoint: "https://auth.slack.example/token",
    },
  });
const oauthStored = (clientId = "stored-client-id") => ({
  kind: "oauth" as const,
  accessToken: "OLD-AT",
  resource: REQUEST.url,
  authorizationServer: {
    issuer: "https://auth.slack.example",
    tokenEndpoint: "https://auth.slack.example/token",
  },
  client: { clientId },
});

describe("ConnectToolWithOAuth : client préenregistré (#286)", () => {
  it("sans enregistrement dynamique : demande locale du client (explique, adresse fixe), jamais de clé fixe", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    const prompt = s.consent.asked[0]!;
    expect(prompt.collects).toBe("oauth_client");
    expect(prompt.lines.join("\n")).toContain("http://127.0.0.1:");
    expect(prompt.lines.join("\n")).toContain(PREREGISTERED_REDIRECT_URI);
    // Rien n'est ouvert avant la saisie.
    expect(s.registrar.calls).toEqual([]);
    expect(s.receiver.redirects).toEqual([]);
    expect(s.browser.opened).toEqual([]);
    expect(s.connecting).not.toHaveBeenCalled();

    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    const outcome = await pending;
    expect(s.connecting).toHaveBeenCalledTimes(1);
    expect(s.receiver.fixedRedirects).toHaveLength(1);
    expect(s.registrar.calls).toEqual([]);
    const url = new URL(s.browser.opened[0]!);
    expect(url.searchParams.get("client_id")).toBe("figma-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(PREREGISTERED_REDIRECT_URI);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(s.tokens.exchanges).toEqual([
      expect.objectContaining({
        clientId: "figma-client-id",
        clientSecret: "figma-client-secret",
        redirectUri: PREREGISTERED_REDIRECT_URI,
      }),
    ]);
    expect(outcome).toMatchObject({
      kind: "connected",
      credential: { kind: "oauth", client: FIGMA_CLIENT },
    });
    expect(s.receiver.last.closed).toBe(true);
  });

  it("client public (sans secret) : aucun secret transmis ni rangé", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true, oauthClient: { clientId: "public-id" } });
    const outcome = await pending;
    expect(s.tokens.exchanges[0]).not.toHaveProperty("clientSecret");
    expect(outcome).toMatchObject({
      kind: "connected",
      credential: { client: { clientId: "public-id" } },
    });
  });

  it("enregistrement refusé par le service : après l'accord en un clic, demande du client ; le serveur éphémère est fermé", async () => {
    const s = setup();
    s.registrar.result = { ok: false };
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.consent.asked[0]!.collects).toBe("none");
    s.consent.answer({ approved: true });
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(2));
    expect(s.consent.asked[1]!.collects).toBe("oauth_client");
    expect(s.browser.opened).toEqual([]);
    expect(s.receiver.redirects[0]!.closed).toBe(true);
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    expect(await pending).toMatchObject({ kind: "connected" });
    expect(s.receiver.fixedRedirects).toHaveLength(1);
    expect(new URL(s.browser.opened[0]!).searchParams.get("redirect_uri")).toBe(
      PREREGISTERED_REDIRECT_URI,
    );
  });

  it("métadonnées refusées : failed avec une phrase du bridge, aucune demande", async () => {
    const s = setup();
    s.discovery.result = { kind: "unsupported" };
    expect(failed(await s.run())).toMatch(/métadonnées|connexion/);
    expect(s.consent.asked).toHaveLength(0);
    expect(s.browser.opened).toEqual([]);
  });

  it("saisie refusée sur l'ordinateur : failed, ni serveur de retour ni navigateur", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: false });
    expect(failed(await pending)).toBe("connexion refusée sur l'ordinateur");
    expect(s.receiver.redirects).toEqual([]);
    expect(s.browser.opened).toEqual([]);
  });

  it("délai dépassé devant la demande du client : failed « délai dépassé »", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: false, reason: "timeout" });
    expect(failed(await pending)).toBe("délai dépassé : relancez la connexion");
  });

  it("accord sans identifiant client, ou identifiant invalide : failed, rien d'ouvert", async () => {
    for (const answer of [
      { approved: true } as const,
      { approved: true, oauthClient: { clientId: "  " } } as const,
      { approved: true, oauthClient: { clientId: "a\nb" } } as const,
    ]) {
      const s = setup();
      s.discovery.result = noRegistration();
      const pending = s.run();
      await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
      s.consent.answer(answer);
      expect(failed(await pending)).toBe("identifiant client manquant ou invalide");
      expect(s.receiver.redirects).toEqual([]);
      expect(s.browser.opened).toEqual([]);
    }
  });

  it("port de retour fixe déjà pris : message dédié, navigateur fermé", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.receiver.fixedPortBusy = true;
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    const message = failed(await pending);
    expect(message).toContain(String(PREREGISTERED_REDIRECT_PORT));
    expect(message).toMatch(/déjà utilisé/);
    expect(message).toMatch(/autre Open Space/);
    expect(s.browser.opened).toEqual([]);
  });

  it("port de retour fixe interdit par le système : message adapté", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.receiver.fixedPortForbidden = true;
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    const message = failed(await pending);
    expect(message).toContain(String(PREREGISTERED_REDIRECT_PORT));
    expect(message).toMatch(/réservé|interdit/);
    expect(s.browser.opened).toEqual([]);
  });

  it("l'adresse affichée et utilisée est celle du récepteur (port réel)", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.receiver.fixedRedirectUri = "http://127.0.0.1:45555/oauth/callback";
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.consent.asked[0]!.lines.join("\n")).toContain(s.receiver.fixedRedirectUri);
    expect(s.consent.asked[0]!.lines.join("\n")).not.toContain(PREREGISTERED_REDIRECT_URI);
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    await pending;
    expect(new URL(s.browser.opened[0]!).searchParams.get("redirect_uri")).toBe(
      s.receiver.fixedRedirectUri,
    );
  });

  it("le serveur de retour reçoit le state attendu (il ne consomme que ce retour-là)", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    await pending;
    expect(s.receiver.last.expectedState).toBe("state-1");
  });

  it("erreur à l'ouverture du serveur de retour fixe : failed générique, cause journalisée sans secret", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.receiver.failure = new Error("EBOOM figma-client-secret");
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    expect(failed(await pending)).toBe(
      "impossible de préparer le retour de la connexion sur cet ordinateur",
    );
    expect(JSON.stringify(s.logger.errors)).not.toContain("figma-client-secret");
  });

  it("client déjà rangé pour la même empreinte : réutilisé sans redemander (accord en un clic seulement)", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.credentials.set(REQUEST.key, oauthStored());
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.consent.asked[0]!.collects).toBe("none");
    s.consent.answer({ approved: true });
    const outcome = await pending;
    expect(s.consent.asked).toHaveLength(1);
    expect(new URL(s.browser.opened[0]!).searchParams.get("client_id")).toBe("stored-client-id");
    expect(outcome).toMatchObject({
      kind: "connected",
      credential: { client: { clientId: "stored-client-id" } },
    });
  });

  it("enregistrement refusé alors qu'un client est rangé : réutilisé, aucune seconde demande", async () => {
    const s = setup();
    s.registrar.result = { ok: false };
    s.credentials.set(REQUEST.key, oauthStored());
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true });
    expect(await pending).toMatchObject({
      kind: "connected",
      credential: { client: { clientId: "stored-client-id" } },
    });
    expect(s.consent.asked).toHaveLength(1);
  });

  it("une clé d'accès rangée n'est pas un client : la demande du client s'affiche", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.credentials.set(REQUEST.key, { kind: "headers", headers: { Authorization: "Bearer k" } });
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    expect(s.consent.asked[0]!.collects).toBe("oauth_client");
    s.consent.answer({ approved: false });
    await pending;
  });

  it("une connexion avec enregistrement automatique garde le port éphémère et ne demande aucun client", async () => {
    const s = setup();
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true });
    await pending;
    expect(s.receiver.fixedRedirects).toEqual([]);
    expect(s.consent.asked).toHaveLength(1);
    expect(s.receiver.last.redirectUri).not.toBe(PREREGISTERED_REDIRECT_URI);
  });

  it("sans terminal interactif : failed avec un message clair, aucune demande", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.consent.interactive = false;
    expect(failed(await s.run())).toMatch(/terminal/);
    expect(s.consent.asked).toHaveLength(0);
  });

  it("ni identifiant client, ni secret, ni état dans les messages ni dans le journal", async () => {
    const s = setup();
    s.discovery.result = noRegistration();
    s.tokens.exchangeResult = { ok: false, reason: "rejected" };
    s.userSignsIn();
    const pending = s.run();
    await vi.waitFor(() => expect(s.consent.asked).toHaveLength(1));
    s.consent.answer({ approved: true, oauthClient: FIGMA_CLIENT });
    const outcome = await pending;
    const everything = JSON.stringify([outcome, s.logger.infos, s.logger.errors]);
    for (const secret of [
      "figma-client-id",
      "figma-client-secret",
      "state-1",
      "CODE-1",
      "verifier-1",
    ]) {
      expect(everything).not.toContain(secret);
    }
  });
});
