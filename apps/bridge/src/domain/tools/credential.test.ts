import { describe, expect, it } from "vitest";
import {
  credentialKey,
  headerCredential,
  environmentCredential,
  bearerHeadersOf,
  oauthCredential,
  renewedOAuthCredential,
  type Credential,
} from "./credential";

describe("credentialKey", () => {
  it("lie l'identifiant à l'empreinte exacte", () => {
    expect(credentialKey("slack", "abc")).not.toBe(credentialKey("slack", "abd"));
    expect(credentialKey("slack", "abc")).not.toBe(credentialKey("autre", "abc"));
  });
});

describe("headerCredential", () => {
  it("Authorization: Bearer par défaut", () => {
    expect(headerCredential(undefined, "xoxb-123")).toEqual({
      ok: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer xoxb-123" } },
    });
  });

  it("en-tête au choix : la valeur est celle saisie", () => {
    expect(headerCredential("X-Api-Key", " abc ")).toEqual({
      ok: true,
      credential: { kind: "headers", headers: { "X-Api-Key": "abc" } },
    });
  });

  it.each([
    ["Mauvais Nom", "v"],
    ["X-A:b", "v"],
    ["X-A", "a\r\nInjecte: 1"],
    ["X-A", ""],
  ])("refuse l'en-tête %j / valeur %j", (name, value) => {
    expect(headerCredential(name, value).ok).toBe(false);
  });

  it("le message de refus ne contient pas la valeur saisie", () => {
    const result = headerCredential("X-A", "secret\nvaleur");
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});

describe("environmentCredential", () => {
  it("accepte des variables d'environnement bien nommées", () => {
    const result = environmentCredential([["GITHUB_TOKEN", "ghp_x"]]);
    expect(result).toEqual({
      ok: true,
      credential: { kind: "env", env: { GITHUB_TOKEN: "ghp_x" } },
    });
  });

  it("refuse un nom invalide ou une valeur avec contrôle ; liste vide = pas d'identifiant", () => {
    expect(environmentCredential([["1BAD", "v"]]).ok).toBe(false);
    expect(environmentCredential([["A", "v\u0000"]]).ok).toBe(false);
    expect(environmentCredential([])).toEqual({ ok: true, credential: undefined });
  });

  it("le type Credential est discriminé", () => {
    const c: Credential = { kind: "env", env: {} };
    expect(c.kind).toBe("env");
  });
});

describe("Credential oauth (#191)", () => {
  const base = {
    resource: "https://mcp.example/mcp",
    authorizationServer: {
      issuer: "https://auth.example",
      tokenEndpoint: "https://auth.example/token",
    },
    client: { clientId: "client-1" },
  };

  it("range jeton d'accès, jeton de renouvellement, échéance, portée, serveur et client", () => {
    expect(
      oauthCredential({
        ...base,
        now: 1_000,
        token: { accessToken: "AT", refreshToken: "RT", expiresInSeconds: 3600, scope: "read" },
      }),
    ).toEqual({
      ok: true,
      credential: {
        kind: "oauth",
        accessToken: "AT",
        refreshToken: "RT",
        expiresAt: 1_000 + 3_600_000,
        scope: "read",
        ...base,
      },
    });
  });

  it("sans expires_in ni refresh_token : échéance et renouvellement absents", () => {
    const result = oauthCredential({ ...base, now: 1_000, token: { accessToken: "AT" } });
    expect(result.ok && result.credential).toEqual({ kind: "oauth", accessToken: "AT", ...base });
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])(
    "expires_in %j : échéance inconnue",
    (n) => {
      const result = oauthCredential({
        ...base,
        now: 1,
        token: { accessToken: "AT", expiresInSeconds: n },
      });
      expect(result.ok && "expiresAt" in result.credential).toBe(false);
    },
  );

  it.each(["", "  ", "a\r\nX: 1", "a\u0000b"])(
    "jeton d'accès %j refusé, sans le citer",
    (accessToken) => {
      const result = oauthCredential({ ...base, now: 1, token: { accessToken } });
      expect(result.ok).toBe(false);
      expect(!result.ok && result.message).not.toContain("X: 1");
    },
  );

  it("jeton de renouvellement avec caractère de contrôle : refusé", () => {
    expect(
      oauthCredential({ ...base, now: 1, token: { accessToken: "AT", refreshToken: "a\nb" } }).ok,
    ).toBe(false);
  });

  it("bearerHeadersOf injecte Authorization: Bearer", () => {
    const result = oauthCredential({ ...base, now: 1, token: { accessToken: "AT" } });
    if (!result.ok || result.credential?.kind !== "oauth") throw new Error("attendu : oauth");
    expect(bearerHeadersOf(result.credential)).toEqual({ Authorization: "Bearer AT" });
  });

  it("renouvellement : nouveau jeton et échéance, ancien jeton de renouvellement gardé s'il n'est pas renvoyé", () => {
    const first = oauthCredential({
      ...base,
      now: 0,
      token: { accessToken: "AT", refreshToken: "RT", expiresInSeconds: 60, scope: "read" },
    });
    if (!first.ok || first.credential?.kind !== "oauth") throw new Error("attendu : oauth");
    const renewed = renewedOAuthCredential(first.credential, {
      now: 100_000,
      token: { accessToken: "AT2", expiresInSeconds: 120 },
    });
    expect(renewed).toEqual({
      ok: true,
      credential: {
        ...first.credential,
        accessToken: "AT2",
        refreshToken: "RT",
        expiresAt: 100_000 + 120_000,
        scope: "read",
      },
    });
  });

  it("renouvellement : un nouveau jeton de renouvellement remplace l'ancien (rotation)", () => {
    const first = oauthCredential({
      ...base,
      now: 0,
      token: { accessToken: "AT", refreshToken: "RT" },
    });
    if (!first.ok || first.credential?.kind !== "oauth") throw new Error("attendu : oauth");
    const renewed = renewedOAuthCredential(first.credential, {
      now: 5,
      token: { accessToken: "AT2", refreshToken: "RT2" },
    });
    expect(
      renewed.ok && renewed.credential?.kind === "oauth" && renewed.credential.refreshToken,
    ).toBe("RT2");
  });
});
