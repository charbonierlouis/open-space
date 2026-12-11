import { describe, expect, it } from "vitest";
import { buildAuthorizationUrl } from "./authorization-request";

const BASE = {
  authorizationEndpoint: "https://auth.example/authorize",
  clientId: "client-1",
  redirectUri: "http://127.0.0.1:51234/cb/abc",
  state: "state-xyz",
  codeChallenge: "challenge-123",
  resource: "https://mcp.example/mcp",
};

describe("buildAuthorizationUrl", () => {
  it("porte code, PKCE S256, state, resource et redirect_uri loopback", () => {
    const url = new URL(buildAuthorizationUrl(BASE));
    expect(url.origin + url.pathname).toBe("https://auth.example/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: "code",
      client_id: "client-1",
      redirect_uri: "http://127.0.0.1:51234/cb/abc",
      state: "state-xyz",
      code_challenge: "challenge-123",
      code_challenge_method: "S256",
      resource: "https://mcp.example/mcp",
    });
  });

  it("ajoute scope seulement s'il est fourni", () => {
    expect(
      new URL(buildAuthorizationUrl({ ...BASE, scope: "read write" })).searchParams.get("scope"),
    ).toBe("read write");
    expect(new URL(buildAuthorizationUrl(BASE)).searchParams.has("scope")).toBe(false);
  });

  it("garde les paramètres déjà présents sur le point d'accès", () => {
    const url = new URL(
      buildAuthorizationUrl({ ...BASE, authorizationEndpoint: "https://auth.example/a?tenant=7" }),
    );
    expect(url.searchParams.get("tenant")).toBe("7");
    expect(url.searchParams.get("state")).toBe("state-xyz");
  });

  it("un paramètre réservé déjà présent sur le point d'accès est remplacé, jamais doublé", () => {
    const url = new URL(
      buildAuthorizationUrl({
        ...BASE,
        authorizationEndpoint: "https://auth.example/a?state=evil",
      }),
    );
    expect(url.searchParams.getAll("state")).toEqual(["state-xyz"]);
  });

  it.each([
    "https://127.0.0.1:5000/cb",
    "http://evil.example:5000/cb",
    "http://localhost:5000/cb",
    "http://127.0.0.1/cb",
    "http://u:p@127.0.0.1:5000/cb",
    "pas une url",
  ])("redirect_uri non loopback ou sans port refusé : %j", (redirectUri) => {
    expect(() => buildAuthorizationUrl({ ...BASE, redirectUri })).toThrow(/redirect_uri/);
  });
});
