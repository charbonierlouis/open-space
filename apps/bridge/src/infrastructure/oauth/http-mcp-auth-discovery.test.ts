import { describe, expect, it } from "vitest";
import type { HttpClient, HttpRequest, HttpResponse } from "../http/http-client";
import { HttpClientError } from "../http/bounded-http-client";
import { HttpMcpAuthDiscovery } from "./http-mcp-auth-discovery";

const CONNECTOR = "https://mcp.example/mcp";
const METADATA_URL = "https://mcp.example/.well-known/oauth-protected-resource/mcp";

const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): HttpResponse => ({
  status,
  header: (name) => headers[name.toLowerCase()],
  text: JSON.stringify(body),
});

const RESOURCE = { resource: CONNECTOR, authorization_servers: ["https://auth.example"] };
const AS = {
  issuer: "https://auth.example",
  authorization_endpoint: "https://auth.example/authorize",
  token_endpoint: "https://auth.example/token",
  registration_endpoint: "https://auth.example/register",
  code_challenge_methods_supported: ["S256"],
};

/** Client scripté : réponse par adresse ; une adresse inconnue répond 404. */
class ScriptedHttp implements HttpClient {
  readonly requests: HttpRequest[] = [];
  constructor(private readonly routes: Record<string, HttpResponse | Error>) {}
  send(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const route = this.routes[request.url] ?? { status: 404, header: () => undefined, text: "" };
    return route instanceof Error ? Promise.reject(route) : Promise.resolve(route);
  }
}

const unauthorized = (metadata?: string): HttpResponse => ({
  status: 401,
  header: (name) =>
    name.toLowerCase() === "www-authenticate" && metadata
      ? `Bearer resource_metadata="${metadata}"`
      : undefined,
  text: "",
});

const discover = (http: HttpClient, transport: "http" | "sse" = "http", url = CONNECTOR) =>
  new HttpMcpAuthDiscovery(http).discover({ url, transport }, new AbortController().signal);

describe("HttpMcpAuthDiscovery", () => {
  it("401 + resource_metadata : lit les métadonnées de ressource puis du serveur d'autorisation", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, { ...RESOURCE, scopes_supported: ["read", "write"] }),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    expect(await discover(http)).toEqual({
      kind: "oauth",
      resource: CONNECTOR,
      scope: "read write",
      authorizationServer: {
        issuer: "https://auth.example",
        authorizationEndpoint: "https://auth.example/authorize",
        tokenEndpoint: "https://auth.example/token",
        registrationEndpoint: "https://auth.example/register",
      },
    });
  });

  it("interroge le connecteur sans en-tête d'identité : POST initialize pour http, GET pour sse", async () => {
    const http = new ScriptedHttp({ [CONNECTOR]: json(200, {}) });
    await discover(http, "http");
    await discover(http, "sse");
    const [post, get] = http.requests;
    expect(post).toMatchObject({ method: "POST", followRedirects: false, discardBody: true });
    expect(JSON.parse(post!.body!)).toMatchObject({ method: "initialize" });
    expect(Object.keys(post!.headers ?? {}).map((h) => h.toLowerCase())).not.toContain(
      "authorization",
    );
    expect(get).toMatchObject({ method: "GET", discardBody: true });
  });

  it("autre statut que 401 : pas d'OAuth détecté", async () => {
    expect(await discover(new ScriptedHttp({ [CONNECTOR]: json(200, {}) }))).toEqual({
      kind: "none",
    });
    expect(await discover(new ScriptedHttp({ [CONNECTOR]: json(500, {}) }))).toEqual({
      kind: "none",
    });
  });

  it("401 sans resource_metadata : emplacement bien connu RFC 9728", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(),
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    expect((await discover(http)).kind).toBe("oauth");
  });

  it("401 sans aucune métadonnée trouvable : pas d'OAuth détecté", async () => {
    expect(await discover(new ScriptedHttp({ [CONNECTOR]: unauthorized() }))).toEqual({
      kind: "none",
    });
  });

  it("resource différent de l'URL du connecteur : refusé (unsupported)", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, { ...RESOURCE, resource: "https://autre.example/mcp" }),
    });
    expect(await discover(http)).toEqual({ kind: "unsupported" });
  });

  it("adresse de métadonnées en http pour un connecteur distant : ignorée, jamais interrogée", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized("http://mcp.example/meta"),
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    await discover(http);
    expect(http.requests.map((r) => r.url)).not.toContain("http://mcp.example/meta");
  });

  it("serveur d'autorisation sans S256 : refusé (unsupported)", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, {
        ...AS,
        code_challenge_methods_supported: ["plain"],
      }),
    });
    expect(await discover(http)).toEqual({ kind: "unsupported" });
  });

  it("repli OpenID Connect quand RFC 8414 est absent", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/openid-configuration": json(200, AS),
    });
    expect((await discover(http)).kind).toBe("oauth");
  });

  it("métadonnées du serveur d'autorisation introuvables : unsupported", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, RESOURCE),
    });
    expect(await discover(http)).toEqual({ kind: "unsupported" });
  });

  it("les métadonnées sont lues avec redirections bornées (même hôte), sans corps ni identité", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    await discover(http);
    for (const request of http.requests.slice(1)) {
      expect(request).toMatchObject({ method: "GET", followRedirects: true });
      expect(request.body).toBeUndefined();
    }
  });

  it("document qui n'est pas du JSON : traité comme introuvable", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: { status: 200, header: () => undefined, text: "<html>" },
    });
    expect(await discover(http)).toEqual({ kind: "none" });
  });

  it("connecteur injoignable : l'erreur remonte (l'appelant retombe sur la clé)", async () => {
    const http = new ScriptedHttp({ [CONNECTOR]: new HttpClientError("network") });
    await expect(discover(http)).rejects.toBeInstanceOf(HttpClientError);
  });

  it("connecteur local : serveur d'autorisation en http de bouclage accepté", async () => {
    const connector = "http://127.0.0.1:9000/mcp";
    const meta = "http://127.0.0.1:9000/.well-known/oauth-protected-resource/mcp";
    const issuer = "http://127.0.0.1:9100";
    const http = new ScriptedHttp({
      [connector]: unauthorized(meta),
      [meta]: json(200, { resource: connector, authorization_servers: [issuer] }),
      [`${issuer}/.well-known/oauth-authorization-server`]: json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        registration_endpoint: `${issuer}/register`,
        code_challenge_methods_supported: ["S256"],
      }),
    });
    expect((await discover(http, "http", connector)).kind).toBe("oauth");
  });
});

describe("HttpMcpAuthDiscovery.discoverFromChallenge (#192)", () => {
  const fromChallenge = (http: HttpClient, challenge: string | undefined, url = CONNECTOR) =>
    new HttpMcpAuthDiscovery(http).discoverFromChallenge(
      url,
      challenge,
      new AbortController().signal,
    );

  it("instruit le défi sans renvoyer d'initialize : métadonnées de ressource puis du serveur d'autorisation", async () => {
    const http = new ScriptedHttp({
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    const result = await fromChallenge(http, `Bearer resource_metadata="${METADATA_URL}"`);
    expect(result.kind).toBe("oauth");
    expect(http.requests.map((r) => r.method)).toEqual(["GET", "GET"]);
    expect(http.requests.some((r) => r.url === CONNECTOR)).toBe(false);
  });

  it("sans en-tête WWW-Authenticate : emplacement bien connu", async () => {
    const http = new ScriptedHttp({
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    expect((await fromChallenge(http, undefined)).kind).toBe("oauth");
  });

  it("aucune métadonnée trouvable : none", async () => {
    expect(await fromChallenge(new ScriptedHttp({}), 'Bearer realm="x"')).toEqual({ kind: "none" });
  });

  it("métadonnées refusées : unsupported", async () => {
    const http = new ScriptedHttp({
      [METADATA_URL]: json(200, { ...RESOURCE, resource: "https://autre.example/mcp" }),
    });
    expect(await fromChallenge(http, undefined)).toEqual({ kind: "unsupported" });
  });

  it("discover reste « initialize puis défi » : même résultat qu'avant", async () => {
    const http = new ScriptedHttp({
      [CONNECTOR]: unauthorized(METADATA_URL),
      [METADATA_URL]: json(200, RESOURCE),
      "https://auth.example/.well-known/oauth-authorization-server": json(200, AS),
    });
    expect((await discover(http)).kind).toBe("oauth");
  });
});
