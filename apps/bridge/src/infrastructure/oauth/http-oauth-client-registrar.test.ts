import { describe, expect, it } from "vitest";
import { HttpClientError } from "../http/bounded-http-client";
import type { HttpClient, HttpRequest, HttpResponse } from "../http/http-client";
import { HttpOAuthClientRegistrar } from "./http-oauth-client-registrar";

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

const register = (http: HttpClient) =>
  new HttpOAuthClientRegistrar(http).register(
    "https://auth.example/register",
    "http://127.0.0.1:51234/callback/x",
    new AbortController().signal,
  );

describe("HttpOAuthClientRegistrar (RFC 7591)", () => {
  it("enregistre un client public avec l'adresse de retour 127.0.0.1, sans suivre de redirection", async () => {
    const http = new OneShot(reply(201, { client_id: "abc" }));
    expect(await register(http)).toEqual({ ok: true, client: { clientId: "abc" } });
    expect(http.request).toMatchObject({
      url: "https://auth.example/register",
      method: "POST",
      followRedirects: false,
    });
    expect(JSON.parse(http.request!.body!)).toMatchObject({
      redirect_uris: ["http://127.0.0.1:51234/callback/x"],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    });
  });

  it("garde le secret du client et son échéance (secondes → ms, 0 = sans échéance)", async () => {
    expect(
      await register(
        new OneShot(
          reply(201, { client_id: "a", client_secret: "s", client_secret_expires_at: 2_000 }),
        ),
      ),
    ).toEqual({
      ok: true,
      client: { clientId: "a", clientSecret: "s", clientSecretExpiresAt: 2_000_000 },
    });
    expect(
      await register(
        new OneShot(
          reply(201, { client_id: "a", client_secret: "s", client_secret_expires_at: 0 }),
        ),
      ),
    ).toEqual({ ok: true, client: { clientId: "a", clientSecret: "s" } });
  });

  it.each([
    reply(400, { error: "invalid_redirect_uri" }),
    reply(404, ""),
    reply(302, ""),
    reply(201, "pas du json"),
    reply(201, { client_id: "" }),
    reply(201, { client_id: 3 }),
    reply(201, []),
  ])("réponse inutilisable %#: pas d'enregistrement", async (response) => {
    expect(await register(new OneShot(response))).toEqual({ ok: false });
  });

  it("erreur réseau : lève (l'appelant la journalise et refuse)", async () => {
    await expect(register(new OneShot(new HttpClientError("timeout")))).rejects.toBeInstanceOf(
      HttpClientError,
    );
  });
});
