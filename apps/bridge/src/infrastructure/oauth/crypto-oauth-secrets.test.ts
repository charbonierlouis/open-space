import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CryptoOAuthSecrets } from "./crypto-oauth-secrets";

describe("CryptoOAuthSecrets", () => {
  it("state : imprévisible, base64url, assez long, jamais deux fois le même", () => {
    const secrets = new CryptoOAuthSecrets();
    const states = new Set(Array.from({ length: 50 }, () => secrets.newState()));
    expect(states.size).toBe(50);
    for (const state of states) expect(state).toMatch(/^[A-Za-z0-9_-]{32,}$/);
  });

  it("PKCE : vérificateur de 43 à 128 caractères, défi = base64url(SHA-256(vérificateur))", () => {
    const { verifier, challenge } = new CryptoOAuthSecrets().newPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });

  it("deux couples PKCE ne se ressemblent pas", () => {
    const secrets = new CryptoOAuthSecrets();
    expect(secrets.newPkce().verifier).not.toBe(secrets.newPkce().verifier);
  });
});
