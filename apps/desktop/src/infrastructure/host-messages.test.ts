import { describe, expect, it } from "vitest";
import { parseHostMessage, parseShellToHostMessage } from "./host-messages";

describe("parseHostMessage (messages venus de l'hôte du bridge, non fiables)", () => {
  it.each([
    [{ type: "listening", host: "127.0.0.1", port: 4317 }],
    [{ type: "failed", message: "port occupé" }],
    [{ type: "pairing-code", code: "ABC123", expiresAt: 1_700_000_000_000 }],
    [{ type: "pairing-locked", until: 1_700_000_000_000 }],
    [{ type: "linked-pages", count: 0 }],
    [{ type: "claude-session-expired" }],
    [{ type: "log", level: "info", line: "bonjour" }],
    [{ type: "log", level: "error", line: "aïe" }],
    [{ type: "stopped" }],
    [{ type: "link-code", requestId: 0, code: "K7M4QX", expiresAt: 1_700_000_000_000 }],
    [{ type: "link-code-refused", requestId: 3, lockedUntil: 1_700_000_000_000 }],
    [{ type: "link-code-refused", requestId: 3, lockedUntil: null }],
  ])("accepte %j", (message) => {
    expect(parseHostMessage(message)).toEqual(message);
  });

  it.each([
    ["rien", undefined],
    ["null", null],
    ["du texte", "listening"],
    ["un type inconnu", { type: "rm-rf" }],
    ["un type absent", { host: "127.0.0.1", port: 1 }],
    ["un port hors limites", { type: "listening", host: "127.0.0.1", port: 70000 }],
    ["un port fractionnaire", { type: "listening", host: "127.0.0.1", port: 1.5 }],
    ["un hôte qui n'est pas du texte", { type: "listening", host: 1, port: 4317 }],
    ["un code mal formé", { type: "pairing-code", code: "ab", expiresAt: 1 }],
    [
      "un code hors de l'alphabet d'appairage",
      { type: "pairing-code", code: "ABCIO1", expiresAt: 1 },
    ],
    ["un code en minuscules", { type: "pairing-code", code: "abc123", expiresAt: 1 }],
    ["un code de lien mal formé", { type: "link-code", requestId: 1, code: "ab", expiresAt: 1 }],
    [
      "un code de lien hors de l'alphabet",
      { type: "link-code", requestId: 1, code: "ABCIO1", expiresAt: 1 },
    ],
    ["un code de lien sans requestId", { type: "link-code", code: "K7M4QX", expiresAt: 1 }],
    ["un requestId négatif", { type: "link-code", requestId: -1, code: "K7M4QX", expiresAt: 1 }],
    [
      "un requestId fractionnaire",
      { type: "link-code-refused", requestId: 1.5, lockedUntil: null },
    ],
    ["un refus sans lockedUntil", { type: "link-code-refused", requestId: 1 }],
    ["un nombre de pages négatif", { type: "linked-pages", count: -1 }],
    ["un niveau de journal inconnu", { type: "log", level: "debug", line: "x" }],
    ["une ligne de journal démesurée", { type: "log", level: "info", line: "x".repeat(100_001) }],
  ])("refuse %s", (_name, message) => {
    expect(parseHostMessage(message)).toBeNull();
  });

  it("écarte les champs inconnus", () => {
    expect(parseHostMessage({ type: "stopped", extra: "x" })).toEqual({ type: "stopped" });
  });

  it("n'accepte pas un champ inconnu sur un code de lien (forme stricte)", () => {
    expect(
      parseHostMessage({ type: "link-code", requestId: 1, code: "K7M4QX", expiresAt: 1, url: "x" }),
    ).toBeNull();
  });
});

describe("parseShellToHostMessage (messages venus de la coque)", () => {
  it("accepte la demande de code de lien", () => {
    expect(parseShellToHostMessage({ type: "issue-link-code", requestId: 2 })).toEqual({
      type: "issue-link-code",
      requestId: 2,
    });
  });

  it.each([
    [{ type: "issue-link-code" }],
    [{ type: "issue-link-code", requestId: -1 }],
    [{ type: "issue-link-code", requestId: "1" }],
    [{ type: "issue-link-code", requestId: 1.5 }],
  ])("refuse la demande de code de lien %j", (message) => {
    expect(parseShellToHostMessage(message)).toBeNull();
  });

  it("accepte la demande d'arrêt", () => {
    expect(parseShellToHostMessage({ type: "stop" })).toEqual({ type: "stop" });
  });

  it.each([[undefined], [null], ["stop"], [{ type: "exit" }], [{}]])("refuse %j", (message) => {
    expect(parseShellToHostMessage(message)).toBeNull();
  });
});
