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
    [{ type: "claude-api-key-rejected" }],
    [{ type: "claude-sign-in", status: "signed_out" }],
    [{ type: "claude-sign-in", status: "subscription" }],
    [{ type: "claude-sign-in", status: "api_key" }],
    [{ type: "claude-sign-in", status: "external" }],
    [{ type: "log", level: "info", line: "bonjour" }],
    [{ type: "log", level: "error", line: "aïe" }],
    [{ type: "stopped" }],
    [{ type: "link-code", requestId: 0, code: "K7M4QX", expiresAt: 1_700_000_000_000 }],
    [{ type: "link-code-refused", requestId: 3, lockedUntil: 1_700_000_000_000 }],
    [{ type: "link-code-refused", requestId: 3, lockedUntil: null }],
    [{ type: "update-prepare", requestId: 4 }],
    [{ type: "update-install" }],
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
    ["update-prepare sans requestId", { type: "update-prepare" }],
    ["update-prepare avec un champ en trop", { type: "update-prepare", requestId: 1, url: "x" }],
    ["update-install avec un champ en trop", { type: "update-install", url: "https://x" }],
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

const PROMPT = {
  title: "Demande de liaison de l'outil « Slack »",
  lines: ["  Origine : http://localhost:3000", "  Empreinte : ab12cd34"],
  warnings: ["Les appels de l'agent seront envoyés à cette adresse exacte."],
  collects: "access_key" as const,
};
const SECRET = "SUPER-SECRET-VALUE-123";

describe("accord local : messages de l'hôte (#156)", () => {
  it("accepte l'indication « clé déjà rangée » de la demande (#148)", () => {
    const message = {
      type: "consent-request",
      requestId: 1,
      prompt: { ...PROMPT, storedCredential: true },
    };
    expect(parseHostMessage(message)).toMatchObject({
      type: "consent-request",
      prompt: { storedCredential: true },
    });
  });

  it.each([
    [{ type: "consent-request", requestId: 4, prompt: PROMPT }],
    [{ type: "consent-request", requestId: 0, prompt: { ...PROMPT, question: "Relier ?" } }],
    [{ type: "consent-request", requestId: 1, prompt: { ...PROMPT, collects: "none" } }],
    [{ type: "consent-request", requestId: 1, prompt: { ...PROMPT, collects: "environment" } }],
    [{ type: "consent-cancel", requestId: 4 }],
  ])("accepte %j", (message) => {
    expect(parseHostMessage(message)).toEqual(message);
  });

  it.each([
    ["un requestId absent", { type: "consent-request", prompt: PROMPT }],
    ["un requestId négatif", { type: "consent-request", requestId: -1, prompt: PROMPT }],
    ["une demande sans prompt", { type: "consent-request", requestId: 1 }],
    ["un champ en trop", { type: "consent-request", requestId: 1, prompt: PROMPT, extra: 1 }],
    [
      "un champ en trop dans le prompt",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, html: "<b>" } },
    ],
    [
      "une saisie inconnue",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, collects: "everything" } },
    ],
    [
      "un titre démesuré",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, title: "x".repeat(501) } },
    ],
    ["un titre vide", { type: "consent-request", requestId: 1, prompt: { ...PROMPT, title: "" } }],
    [
      "une ligne démesurée",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, lines: ["x".repeat(4001)] } },
    ],
    [
      "trop de lignes",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, lines: Array(201).fill("x") } },
    ],
    [
      "trop d'avertissements",
      {
        type: "consent-request",
        requestId: 1,
        prompt: { ...PROMPT, warnings: Array(21).fill("x") },
      },
    ],
    [
      "un avertissement démesuré",
      {
        type: "consent-request",
        requestId: 1,
        prompt: { ...PROMPT, warnings: ["x".repeat(1001)] },
      },
    ],
    [
      "une question démesurée",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, question: "x".repeat(501) } },
    ],
    [
      "une ligne qui n'est pas du texte",
      { type: "consent-request", requestId: 1, prompt: { ...PROMPT, lines: [1] } },
    ],
    ["une annulation sans requestId", { type: "consent-cancel" }],
    ["une annulation avec un champ en trop", { type: "consent-cancel", requestId: 1, why: "x" }],
  ])("refuse %s", (_name, message) => {
    expect(parseHostMessage(message)).toBeNull();
  });
});

describe("accord local : réponses de la coque (#156)", () => {
  const response = (decision: unknown, requestId = 7) => ({
    type: "consent-response",
    requestId,
    decision,
  });

  it.each([
    [response({ approved: false })],
    [response({ approved: true })],
    [response({ approved: true, clearCredential: true })],
    [
      response({
        approved: true,
        credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
      }),
    ],
    [response({ approved: true, credential: { kind: "env", env: { GITHUB_TOKEN: SECRET } } })],
  ])("accepte %j", (message) => {
    expect(parseShellToHostMessage(message)).toEqual(message);
  });

  it.each([
    ["un requestId absent", { type: "consent-response", decision: { approved: false } }],
    ["un requestId fractionnaire", response({ approved: false }, 1.5)],
    ["une décision absente", { type: "consent-response", requestId: 1 }],
    ["un accord non booléen", response({ approved: "yes" })],
    ["un champ en trop", { ...response({ approved: false }), extra: 1 }],
    ["un champ en trop dans la décision", response({ approved: false, reason: "timeout" })],
    [
      "un refus qui porte une clé",
      response({ approved: false, credential: { kind: "env", env: {} } }),
    ],
    [
      "un nom d'en-tête invalide",
      response({ approved: true, credential: { kind: "headers", headers: { "X Bad": "v" } } }),
    ],
    [
      "une valeur d'en-tête vide",
      response({
        approved: true,
        credential: { kind: "headers", headers: { Authorization: " " } },
      }),
    ],
    [
      "un en-tête avec un caractère de contrôle",
      response({
        approved: true,
        credential: { kind: "headers", headers: { Authorization: "a\nb" } },
      }),
    ],
    ["aucun en-tête", response({ approved: true, credential: { kind: "headers", headers: {} } })],
    [
      "un nom de variable invalide",
      response({ approved: true, credential: { kind: "env", env: { "1BAD": "v" } } }),
    ],
    [
      "une valeur de variable avec un caractère de contrôle",
      response({ approved: true, credential: { kind: "env", env: { OK: "a\u0000b" } } }),
    ],
    ["aucune variable", response({ approved: true, credential: { kind: "env", env: {} } })],
    [
      "trop de variables",
      response({
        approved: true,
        credential: {
          kind: "env",
          env: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`V${i}`, "x"])),
        },
      }),
    ],
    [
      "une clé démesurée",
      response({
        approved: true,
        credential: { kind: "headers", headers: { Authorization: "x".repeat(16_385) } },
      }),
    ],
    [
      "une sorte d'identifiant inconnue",
      response({ approved: true, credential: { kind: "cookie", env: {} } }),
    ],
    [
      "un champ en trop dans l'identifiant",
      response({ approved: true, credential: { kind: "env", env: { A: "x" }, extra: 1 } }),
    ],
  ])("refuse %s", (_name, message) => {
    expect(parseShellToHostMessage(message)).toBeNull();
  });
});

describe("messages de la session Claude (#157)", () => {
  it("refuse un statut inconnu ou un champ en trop", () => {
    expect(parseHostMessage({ type: "claude-sign-in", status: "unknown" })).toBeNull();
    expect(
      parseHostMessage({ type: "claude-sign-in", status: "subscription", email: "a@b.c" }),
    ).toBeNull();
  });

  it("accepte la demande de contrôle venue de la coque", () => {
    expect(parseShellToHostMessage({ type: "check-claude-sign-in" })).toEqual({
      type: "check-claude-sign-in",
    });
  });
});

describe("parseShellToHostMessage : mise à jour (#155)", () => {
  it.each([
    [{ type: "update-progress", requestId: 1, percent: 0 }],
    [{ type: "update-progress", requestId: 1, percent: 100 }],
    [{ type: "update-prepared", requestId: 1, result: { kind: "up_to_date" } }],
    [{ type: "update-prepared", requestId: 1, result: { kind: "failed" } }],
    [{ type: "update-prepared", requestId: 1, result: { kind: "ready", version: "1.2.3" } }],
  ])("accepte %j", (message) => {
    expect(parseShellToHostMessage(message)).toEqual(message);
  });

  it.each([
    ["une progression au-delà de 100", { type: "update-progress", requestId: 1, percent: 101 }],
    ["une progression négative", { type: "update-progress", requestId: 1, percent: -1 }],
    ["une progression fractionnaire", { type: "update-progress", requestId: 1, percent: 1.5 }],
    ["un champ en trop", { type: "update-progress", requestId: 1, percent: 1, url: "x" }],
    ["un résultat sans requestId", { type: "update-prepared", result: { kind: "failed" } }],
    ["un résultat inconnu", { type: "update-prepared", requestId: 1, result: { kind: "ok" } }],
    ["ready sans version", { type: "update-prepared", requestId: 1, result: { kind: "ready" } }],
    [
      "ready avec une version qui n'est pas X.Y.Z",
      { type: "update-prepared", requestId: 1, result: { kind: "ready", version: "1.2.3-beta" } },
    ],
    [
      "un résultat avec un champ en trop",
      { type: "update-prepared", requestId: 1, result: { kind: "failed", detail: "x" } },
    ],
  ])("refuse %s", (_name, message) => {
    expect(parseShellToHostMessage(message)).toBeNull();
  });
});

describe("agents au travail (#81)", () => {
  it("accepte la question de la coque et la réponse de l'hôte", () => {
    expect(parseShellToHostMessage({ type: "query-running-agents", requestId: 3 })).toEqual({
      type: "query-running-agents",
      requestId: 3,
    });
    expect(parseHostMessage({ type: "running-agents", requestId: 3, count: 2 })).toEqual({
      type: "running-agents",
      requestId: 3,
      count: 2,
    });
  });

  it.each([
    ["un nombre négatif", { type: "running-agents", requestId: 1, count: -1 }],
    ["un nombre fractionnaire", { type: "running-agents", requestId: 1, count: 1.5 }],
    ["sans requestId", { type: "running-agents", count: 0 }],
    ["un champ en trop", { type: "running-agents", requestId: 1, count: 0, agents: [] }],
  ])("refuse une réponse avec %s", (_name, message) => {
    expect(parseHostMessage(message)).toBeNull();
  });

  it("refuse une question sans requestId valide", () => {
    expect(parseShellToHostMessage({ type: "query-running-agents" })).toBeNull();
    expect(parseShellToHostMessage({ type: "query-running-agents", requestId: -1 })).toBeNull();
  });
});

describe("accord local : client OAuth préenregistré (#286)", () => {
  const request = (collects: string) => ({
    type: "consent-request",
    requestId: 1,
    prompt: { ...PROMPT, collects },
  });
  const response = (decision: unknown) => ({ type: "consent-response", requestId: 3, decision });

  it("accepte une demande qui collecte un client OAuth", () => {
    expect(parseHostMessage(request("oauth_client"))).toEqual(request("oauth_client"));
  });

  it.each([
    [{ approved: true, oauthClient: { clientId: "mon-client" } }],
    [{ approved: true, oauthClient: { clientId: "mon-client", clientSecret: SECRET } }],
  ])("accepte la réponse %j", (decision) => {
    expect(parseShellToHostMessage(response(decision))).toEqual(response(decision));
  });

  it.each([
    ["un identifiant client vide", { approved: true, oauthClient: { clientId: "" } }],
    [
      "un identifiant client avec un retour à la ligne",
      { approved: true, oauthClient: { clientId: "a\nb" } },
    ],
    [
      "un identifiant client démesuré",
      { approved: true, oauthClient: { clientId: "a".repeat(1_025) } },
    ],
    [
      "un secret démesuré",
      { approved: true, oauthClient: { clientId: "a", clientSecret: "s".repeat(20_000) } },
    ],
    [
      "un champ en trop dans le client",
      { approved: true, oauthClient: { clientId: "a", extra: 1 } },
    ],
    ["un refus qui porte un client", { approved: false, oauthClient: { clientId: "a" } }],
    ["un client non objet", { approved: true, oauthClient: "a" }],
  ])("refuse %s", (_name, decision) => {
    expect(parseShellToHostMessage(response(decision))).toBeNull();
  });
});
