import { describe, expect, it } from "vitest";
import {
  MAX_CLIENT_ID_LENGTH,
  MAX_CLIENT_SECRET_LENGTH,
  PREREGISTERED_REDIRECT_PATH,
  PREREGISTERED_REDIRECT_PORT,
  PREREGISTERED_REDIRECT_URI,
  preregisteredOAuthClient,
} from "./preregistered-client";

describe("adresse de retour fixe d'un client préenregistré", () => {
  it("est sur 127.0.0.1, avec un port constant et un chemin fixe", () => {
    expect(PREREGISTERED_REDIRECT_URI).toBe(
      `http://127.0.0.1:${PREREGISTERED_REDIRECT_PORT}${PREREGISTERED_REDIRECT_PATH}`,
    );
    expect(PREREGISTERED_REDIRECT_PORT).toBeGreaterThan(1024);
    expect(PREREGISTERED_REDIRECT_PATH.startsWith("/")).toBe(true);
  });
});

describe("preregisteredOAuthClient (objet-valeur)", () => {
  it("identifiant seul : client public", () => {
    expect(preregisteredOAuthClient("abc123", undefined)).toEqual({
      ok: true,
      client: { clientId: "abc123" },
    });
  });

  it("identifiant et secret : les deux sont gardés", () => {
    expect(preregisteredOAuthClient("abc123", "s3cr3t")).toEqual({
      ok: true,
      client: { clientId: "abc123", clientSecret: "s3cr3t" },
    });
  });

  it("rogne les espaces de l'identifiant ; un secret vide vaut client public", () => {
    expect(preregisteredOAuthClient("  abc123  ", "   ")).toEqual({
      ok: true,
      client: { clientId: "abc123" },
    });
  });

  it("rogne aussi le secret (copier-coller avec espaces ou retour à la ligne)", () => {
    expect(preregisteredOAuthClient("abc", "  s3cr3t \n")).toEqual({
      ok: true,
      client: { clientId: "abc", clientSecret: "s3cr3t" },
    });
  });

  it("refuse un identifiant vide", () => {
    expect(preregisteredOAuthClient("   ", undefined)).toMatchObject({ ok: false });
  });

  it("refuse un identifiant trop long ou avec un caractère de contrôle ou une espace interne", () => {
    expect(preregisteredOAuthClient("a".repeat(MAX_CLIENT_ID_LENGTH + 1), undefined).ok).toBe(
      false,
    );
    expect(preregisteredOAuthClient("a".repeat(MAX_CLIENT_ID_LENGTH), undefined).ok).toBe(true);
    expect(preregisteredOAuthClient("ab\ncd", undefined).ok).toBe(false);
    expect(preregisteredOAuthClient("ab\u0007cd", undefined).ok).toBe(false);
    expect(preregisteredOAuthClient("ab cd", undefined).ok).toBe(false);
  });

  it("refuse un secret trop long ou avec un caractère de contrôle", () => {
    expect(preregisteredOAuthClient("abc", "s".repeat(MAX_CLIENT_SECRET_LENGTH + 1)).ok).toBe(
      false,
    );
    expect(preregisteredOAuthClient("abc", "s".repeat(MAX_CLIENT_SECRET_LENGTH)).ok).toBe(true);
    expect(preregisteredOAuthClient("abc", "se\ncret").ok).toBe(false);
  });

  it("les messages de refus ne reprennent jamais la saisie", () => {
    const bad = preregisteredOAuthClient("ID-SECRET\u0007x", "SECRET-VALUE\u0007");
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.message).not.toContain("ID-SECRET");
      expect(bad.message).not.toContain("SECRET-VALUE");
    }
    const tooLongSecret = preregisteredOAuthClient("abc", `SECRET-${"s".repeat(5_000)}`);
    if (!tooLongSecret.ok) expect(tooLongSecret.message).not.toContain("SECRET-");
  });
});
