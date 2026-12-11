import { describe, expect, it } from "vitest";
import {
  authorizationServerMetadataUrls,
  parseAuthorizationServerMetadata,
} from "./authorization-server-metadata";

const ISSUER = "https://auth.example";
const CONNECTOR = "https://mcp.example/mcp";
const GOOD = {
  issuer: ISSUER,
  authorization_endpoint: "https://auth.example/authorize",
  token_endpoint: "https://auth.example/token",
  registration_endpoint: "https://auth.example/register",
  code_challenge_methods_supported: ["plain", "S256"],
  scopes_supported: ["read"],
};

const parse = (raw: unknown, connector = CONNECTOR, issuer = ISSUER) =>
  parseAuthorizationServerMetadata(raw, { issuer, connectorUrl: connector });

describe("parseAuthorizationServerMetadata (RFC 8414)", () => {
  it("lit les points d'accès d'un serveur conforme", () => {
    expect(parse(GOOD)).toEqual({
      ok: true,
      value: {
        issuer: ISSUER,
        authorizationEndpoint: "https://auth.example/authorize",
        tokenEndpoint: "https://auth.example/token",
        registrationEndpoint: "https://auth.example/register",
      },
    });
  });

  it("sans registration_endpoint : accepté, l'enregistrement est simplement absent", () => {
    const { registration_endpoint: _omitted, ...without } = GOOD;
    const result = parse(without);
    expect(result.ok && result.value.registrationEndpoint).toBeUndefined();
  });

  it("S256 exigé : absent de la liste, liste absente ou mal formée : refus", () => {
    expect(parse({ ...GOOD, code_challenge_methods_supported: ["plain"] })).toEqual({
      ok: false,
      reason: "pkce_s256_required",
    });
    expect(parse({ ...GOOD, code_challenge_methods_supported: undefined })).toEqual({
      ok: false,
      reason: "pkce_s256_required",
    });
    expect(parse({ ...GOOD, code_challenge_methods_supported: "S256" })).toEqual({
      ok: false,
      reason: "pkce_s256_required",
    });
  });

  it("issuer différent de celui interrogé : refus", () => {
    expect(parse({ ...GOOD, issuer: "https://autre.example" })).toEqual({
      ok: false,
      reason: "issuer_mismatch",
    });
  });

  it.each(["authorization_endpoint", "token_endpoint"])("%s manquant : refus", (field) => {
    expect(parse({ ...GOOD, [field]: undefined })).toEqual({
      ok: false,
      reason: "missing_endpoint",
    });
  });

  it.each(["authorization_endpoint", "token_endpoint", "registration_endpoint"])(
    "%s en http vers un hôte distant : refus",
    (field) => {
      expect(parse({ ...GOOD, [field]: "http://auth.example/x" })).toEqual({
        ok: false,
        reason: "insecure_endpoint",
      });
    },
  );

  it("connecteur local : endpoints http loopback acceptés", () => {
    const issuer = "http://127.0.0.1:9100";
    const local = {
      ...GOOD,
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`,
    };
    expect(parse(local, "http://127.0.0.1:9000/mcp", issuer).ok).toBe(true);
  });

  it("connecteur distant : endpoints http loopback refusés", () => {
    const issuer = "http://127.0.0.1:9100";
    const local = {
      ...GOOD,
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
    };
    expect(parse(local, CONNECTOR, issuer)).toEqual({ ok: false, reason: "insecure_endpoint" });
  });

  it.each([null, "x", 4, [], undefined])("document non objet %j : refus", (raw) => {
    expect(parse(raw)).toEqual({ ok: false, reason: "invalid_document" });
  });
});

describe("authorizationServerMetadataUrls", () => {
  it("émetteur sans chemin : RFC 8414 puis OpenID Connect", () => {
    expect(authorizationServerMetadataUrls("https://auth.example")).toEqual([
      "https://auth.example/.well-known/oauth-authorization-server",
      "https://auth.example/.well-known/openid-configuration",
    ]);
  });

  it("émetteur avec chemin : insertion RFC 8414, insertion puis ajout OpenID Connect", () => {
    expect(authorizationServerMetadataUrls("https://auth.example/tenant/1")).toEqual([
      "https://auth.example/.well-known/oauth-authorization-server/tenant/1",
      "https://auth.example/.well-known/openid-configuration/tenant/1",
      "https://auth.example/tenant/1/.well-known/openid-configuration",
    ]);
  });
});
