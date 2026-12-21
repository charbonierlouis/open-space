import { describe, expect, it } from "vitest";
import {
  credentialKey,
  headerCredential,
  environmentCredential,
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
