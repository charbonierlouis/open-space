import { describe, expect, it } from "vitest";
import {
  ClaudeNotSignedInError,
  isNotSignedInError,
  isNotSignedInText,
  NOT_SIGNED_IN_MESSAGE,
} from "./not-signed-in";

describe("isNotSignedInText : identifiants Claude absents, expirés ou refusés (#216)", () => {
  it.each([
    "Not logged in · Please run /login",
    "not logged in",
    "Invalid API key · Please run /login",
    "Invalid API key · Fix external API key",
    "OAuth token has expired. Please obtain a new token or refresh your existing token.",
    "Please run /login to authenticate",
    "API Error: 401 authentication_error: invalid x-api-key",
    "Failed to authenticate. API Error: 401",
  ])("reconnaît %j", (text) => {
    expect(isNotSignedInText(text)).toBe(true);
  });

  it.each([
    "réseau coupé",
    "MCP server github: authentication failed",
    "Failed to authenticate with the Slack connector",
    "authentication_failed",
    "Invalid API key",
    "Missing API key",
    "Invalid authentication credentials",
    "nombre maximal de tours atteint",
    "Claude usage limit reached",
    "error_during_execution",
    "",
    "la session du CEO a échoué (error_max_turns)",
  ])("ne reconnaît pas %j", (text) => {
    expect(isNotSignedInText(text)).toBe(false);
  });
});

describe("isNotSignedInError", () => {
  it("reconnaît l'erreur typée, une Error dont le message est reconnu, ou un texte brut", () => {
    expect(isNotSignedInError(new ClaudeNotSignedInError())).toBe(true);
    expect(isNotSignedInError(new Error("Not logged in · Please run /login"))).toBe(true);
    expect(isNotSignedInError("Invalid API key · Please run /login")).toBe(true);
  });

  it("ignore toute autre valeur", () => {
    expect(isNotSignedInError(new Error("réseau coupé"))).toBe(false);
    expect(isNotSignedInError(new Error("MCP server github: authentication failed"))).toBe(false);
    expect(isNotSignedInError(undefined)).toBe(false);
    expect(isNotSignedInError(42)).toBe(false);
  });
});

describe("message affiché", () => {
  it("est un texte du bridge, en français, sans erreur brute", () => {
    expect(NOT_SIGNED_IN_MESSAGE).toBe("Claude n'est pas connecté sur cet ordinateur");
    expect(new ClaudeNotSignedInError().message).toBe(NOT_SIGNED_IN_MESSAGE);
  });
});
