import { describe, expect, it } from "vitest";
import { HttpClientError } from "../http/bounded-http-client";
import type { HttpClient, HttpRequest, HttpResponse } from "../http/http-client";
import { HttpTokenExchanger } from "./http-token-exchanger";

class OneShot implements HttpClient {
  request: HttpRequest | undefined;
  constructor(private readonly outcome: HttpResponse | Error) {}
  send(request: HttpRequest): Promise<HttpResponse> {
    this.request = request;
    return this.outcome instanceof Error
      ? Promise.reject(this.outcome)
      : Promise.resolve(this.outcome);
  }
}

const reply = (status: number, body: unknown): HttpResponse => ({
  status,
  header: () => undefined,
  text: typeof body === "string" ? body : JSON.stringify(body),
});

const signal = new AbortController().signal;
const CODE = {
  tokenEndpoint: "https://auth.example/token",
  clientId: "client-1",
  code: "CODE-1",
  codeVerifier: "VERIFIER-1",
  redirectUri: "http://127.0.0.1:5/cb",
  resource: "https://mcp.example/mcp",
};
const REFRESH = {
  tokenEndpoint: "https://auth.example/token",
  clientId: "client-1",
  refreshToken: "RT-1",
  resource: "https://mcp.example/mcp",
};

describe("HttpTokenExchanger : échange du code", () => {
  it("POST formulaire avec PKCE et resource, sans suivre de redirection", async () => {
    const http = new OneShot(
      reply(200, {
        access_token: "AT",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "RT",
        scope: "read",
      }),
    );
    const result = await new HttpTokenExchanger(http).exchangeCode(CODE, signal);
    expect(result).toEqual({
      ok: true,
      tokens: { accessToken: "AT", refreshToken: "RT", expiresInSeconds: 3600, scope: "read" },
    });
    expect(http.request).toMatchObject({
      url: "https://auth.example/token",
      method: "POST",
      followRedirects: false,
    });
    expect(http.request!.headers).toMatchObject({
      "Content-Type": "application/x-www-form-urlencoded",
    });
    expect(Object.fromEntries(new URLSearchParams(http.request!.body))).toEqual({
      grant_type: "authorization_code",
      code: "CODE-1",
      code_verifier: "VERIFIER-1",
      redirect_uri: "http://127.0.0.1:5/cb",
      client_id: "client-1",
      resource: "https://mcp.example/mcp",
    });
  });

  it("client avec secret : client_secret dans le corps", async () => {
    const http = new OneShot(reply(200, { access_token: "AT", token_type: "bearer" }));
    await new HttpTokenExchanger(http).exchangeCode({ ...CODE, clientSecret: "S" }, signal);
    expect(new URLSearchParams(http.request!.body).get("client_secret")).toBe("S");
  });

  it.each([
    [reply(400, { error: "invalid_grant" }), "rejected"],
    [reply(401, ""), "rejected"],
    [reply(500, ""), "unavailable"],
    [reply(302, ""), "unavailable"],
    [reply(200, "pas du json"), "unavailable"],
    [reply(200, { token_type: "bearer" }), "unavailable"],
    [reply(200, { access_token: "AT", token_type: "mac" }), "unavailable"],
    [reply(200, { access_token: "", token_type: "bearer" }), "unavailable"],
  ] as const)("réponse %#: refus %s", async (response, reason) => {
    expect(await new HttpTokenExchanger(new OneShot(response)).exchangeCode(CODE, signal)).toEqual({
      ok: false,
      reason,
    });
  });

  it("expires_in non numérique ou négatif : ignoré", async () => {
    const result = await new HttpTokenExchanger(
      new OneShot(reply(200, { access_token: "AT", token_type: "bearer", expires_in: "x" })),
    ).exchangeCode(CODE, signal);
    expect(result).toEqual({ ok: true, tokens: { accessToken: "AT" } });
  });

  it("erreur réseau : unavailable, jamais le texte de l'erreur", async () => {
    const result = await new HttpTokenExchanger(
      new OneShot(new HttpClientError("network")),
    ).exchangeCode(CODE, signal);
    expect(result).toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("HttpTokenExchanger : renouvellement", () => {
  it("POST grant_type=refresh_token avec client et resource", async () => {
    const http = new OneShot(reply(200, { access_token: "AT2", token_type: "Bearer" }));
    const result = await new HttpTokenExchanger(http).refresh(REFRESH, signal);
    expect(result).toEqual({ ok: true, tokens: { accessToken: "AT2" } });
    expect(Object.fromEntries(new URLSearchParams(http.request!.body))).toEqual({
      grant_type: "refresh_token",
      refresh_token: "RT-1",
      client_id: "client-1",
      resource: "https://mcp.example/mcp",
    });
  });

  it("invalid_grant : rejected (jeton révoqué)", async () => {
    const result = await new HttpTokenExchanger(
      new OneShot(reply(400, { error: "invalid_grant" })),
    ).refresh(REFRESH, signal);
    expect(result).toEqual({ ok: false, reason: "rejected" });
  });
});
