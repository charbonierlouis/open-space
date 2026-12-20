import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";
import {
  consentTimeoutFrom,
  DEFAULT_CONSENT_TIMEOUT_MS,
  ShellLocalConsent,
} from "./shell-local-consent";

const SECRET = "SUPER-SECRET-VALUE-123";
const prompt = (
  collects: "none" | "environment" | "access_key" | "oauth_client" = "access_key",
) => ({
  title: "Demande de liaison de l'outil « Slack »",
  lines: ["  Origine : http://localhost:3000"],
  warnings: ["avertissement"],
  collects,
});
const HEADERS = {
  kind: "headers" as const,
  headers: { Authorization: `Bearer ${SECRET}` },
};
const ENV = { kind: "env" as const, env: { GITHUB_TOKEN: SECRET } };

let sent: BridgeHostMessage[];
let consent: ShellLocalConsent;
beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  consent = new ShellLocalConsent((message) => void sent.push(message));
});
afterEach(() => vi.useRealTimers());

const requestIds = () => sent.flatMap((m) => (m.type === "consent-request" ? [m.requestId] : []));

describe("ShellLocalConsent (accord local relayé à la coque)", () => {
  it("est interactif : la coque peut afficher la demande", () => {
    expect(consent.interactive).toBe(true);
    expect(DEFAULT_CONSENT_TIMEOUT_MS).toBe(120_000);
  });

  it("envoie la demande à la coque puis rend l'accord reçu", async () => {
    const pending = consent.ask(prompt("none"), new AbortController().signal);
    expect(sent).toEqual([{ type: "consent-request", requestId: 0, prompt: prompt("none") }]);
    consent.handleResponse(0, { approved: true });
    await expect(pending).resolves.toEqual({ approved: true });
  });

  it("rend la clé d'accès saisie", async () => {
    const pending = consent.ask(prompt("access_key"), new AbortController().signal);
    consent.handleResponse(0, { approved: true, credential: HEADERS });
    await expect(pending).resolves.toEqual({ approved: true, credential: HEADERS });
  });

  it("rend les variables d'environnement saisies", async () => {
    const pending = consent.ask(prompt("environment"), new AbortController().signal);
    consent.handleResponse(0, { approved: true, credential: ENV });
    await expect(pending).resolves.toEqual({ approved: true, credential: ENV });
  });

  it("rend la suppression de la clé rangée quand la demande en annonçait une (#148)", async () => {
    const pending = consent.ask(
      { ...prompt("access_key"), storedCredential: true },
      new AbortController().signal,
    );
    consent.handleResponse(0, { approved: true, clearCredential: true });
    await expect(pending).resolves.toEqual({ approved: true, clearCredential: true });
  });

  it("refuse une suppression de clé quand aucune clé n'est rangée (la coque ne peut pas l'imposer)", async () => {
    const pending = consent.ask(prompt("access_key"), new AbortController().signal);
    consent.handleResponse(0, { approved: true, clearCredential: true });
    await expect(pending).resolves.toEqual({ approved: false });
  });

  it("rend le refus", async () => {
    const pending = consent.ask(prompt(), new AbortController().signal);
    consent.handleResponse(0, { approved: false });
    await expect(pending).resolves.toEqual({ approved: false });
  });

  it("accord sans clé accepté même quand une clé était possible", async () => {
    const pending = consent.ask(prompt("access_key"), new AbortController().signal);
    consent.handleResponse(0, { approved: true });
    await expect(pending).resolves.toEqual({ approved: true });
  });

  it.each([
    ["une clé pour une demande sans saisie", "none", HEADERS],
    ["des variables pour un connecteur distant", "access_key", ENV],
    ["des en-têtes pour une commande locale", "environment", HEADERS],
  ] as const)(
    "refuse %s (la coque ne peut pas imposer une autre saisie)",
    async (_n, collects, credential) => {
      const pending = consent.ask(prompt(collects), new AbortController().signal);
      consent.handleResponse(0, { approved: true, credential });
      await expect(pending).resolves.toEqual({ approved: false });
    },
  );

  it("sans réponse au bout de 120 s : refus « timeout » et annulation envoyée à la coque", async () => {
    const pending = consent.ask(prompt(), new AbortController().signal);
    await vi.advanceTimersByTimeAsync(DEFAULT_CONSENT_TIMEOUT_MS - 1);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ approved: false, reason: "timeout" });
    expect(sent.at(-1)).toEqual({ type: "consent-cancel", requestId: 0 });
  });

  it("le délai est réglable (tests)", async () => {
    const short = new ShellLocalConsent((m) => void sent.push(m), { timeoutMs: 50 });
    const pending = short.ask(prompt(), new AbortController().signal);
    await vi.advanceTimersByTimeAsync(50);
    await expect(pending).resolves.toEqual({ approved: false, reason: "timeout" });
  });

  it("l'arrêt du bridge (signal) donne un refus et annule l'affichage", async () => {
    const controller = new AbortController();
    const pending = consent.ask(prompt(), controller.signal);
    controller.abort();
    await expect(pending).resolves.toEqual({ approved: false });
    expect(sent.at(-1)).toEqual({ type: "consent-cancel", requestId: 0 });
  });

  it("un signal déjà interrompu : refus sans rien envoyer", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(consent.ask(prompt(), controller.signal)).resolves.toEqual({ approved: false });
    expect(sent).toEqual([]);
  });

  it("une réponse arrivée après le délai est ignorée", async () => {
    const pending = consent.ask(prompt(), new AbortController().signal);
    await vi.advanceTimersByTimeAsync(DEFAULT_CONSENT_TIMEOUT_MS);
    await pending;
    consent.handleResponse(0, { approved: true });
    const next = consent.ask(prompt("none"), new AbortController().signal);
    consent.handleResponse(0, { approved: true }); // ancien identifiant
    consent.handleResponse(1, { approved: false });
    await expect(next).resolves.toEqual({ approved: false });
  });

  it("ignore une réponse dont le requestId est inconnu", async () => {
    const pending = consent.ask(prompt(), new AbortController().signal);
    consent.handleResponse(42, { approved: true });
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    consent.handleResponse(0, { approved: false });
    await expect(pending).resolves.toEqual({ approved: false });
  });

  it("une seule demande à la fois : la seconde est refusée aussitôt, sans rien envoyer", async () => {
    const first = consent.ask(prompt(), new AbortController().signal);
    await expect(consent.ask(prompt(), new AbortController().signal)).resolves.toEqual({
      approved: false,
    });
    expect(requestIds()).toEqual([0]);
    consent.handleResponse(0, { approved: true, credential: HEADERS });
    await expect(first).resolves.toEqual({ approved: true, credential: HEADERS });
  });

  it("une nouvelle demande reçoit un nouvel identifiant après la réponse", async () => {
    const first = consent.ask(prompt("none"), new AbortController().signal);
    consent.handleResponse(0, { approved: true });
    await first;
    const second = consent.ask(prompt("none"), new AbortController().signal);
    expect(requestIds()).toEqual([0, 1]);
    consent.handleResponse(1, { approved: true });
    await expect(second).resolves.toEqual({ approved: true });
  });

  it("n'envoie le secret nulle part : il n'est jamais renvoyé à la coque", async () => {
    const pending = consent.ask(prompt(), new AbortController().signal);
    consent.handleResponse(0, { approved: true, credential: HEADERS });
    await pending;
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });
});

describe("consentTimeoutFrom (réglage de test du délai)", () => {
  it.each([["999999"], ["0"], ["-5"], ["abc"], ["1.5"], [""], [undefined]])(
    "%j : délai par défaut (120 s)",
    (raw) => {
      expect(consentTimeoutFrom(raw)).toBe(120_000);
    },
  );

  it.each([
    ["300", 300],
    ["120000", 120_000],
    ["1", 1],
  ])("%j : %i ms", (raw, expected) => {
    expect(consentTimeoutFrom(raw)).toBe(expected);
  });
});

describe("ShellLocalConsent : client OAuth préenregistré (#286)", () => {
  it("rend le client saisi (identifiant et secret)", async () => {
    const pending = consent.ask(prompt("oauth_client"), new AbortController().signal);
    consent.handleResponse(0, {
      approved: true,
      oauthClient: { clientId: "mon-client", clientSecret: SECRET },
    });
    await expect(pending).resolves.toEqual({
      approved: true,
      oauthClient: { clientId: "mon-client", clientSecret: SECRET },
    });
  });

  it("rend l'accord sans client (le cas d'usage le refusera)", async () => {
    const pending = consent.ask(prompt("oauth_client"), new AbortController().signal);
    consent.handleResponse(0, { approved: true });
    await expect(pending).resolves.toEqual({ approved: true });
  });

  it.each(["none", "access_key", "environment"] as const)(
    "refuse un client pour une demande qui collecte « %s »",
    async (collects) => {
      const pending = consent.ask(prompt(collects), new AbortController().signal);
      consent.handleResponse(0, { approved: true, oauthClient: { clientId: "mon-client" } });
      await expect(pending).resolves.toEqual({ approved: false });
    },
  );

  it("refuse une clé d'accès ou une suppression de clé pour une demande de client", async () => {
    const a = consent.ask(prompt("oauth_client"), new AbortController().signal);
    consent.handleResponse(0, { approved: true, credential: HEADERS });
    await expect(a).resolves.toEqual({ approved: false });
    const b = consent.ask(
      { ...prompt("oauth_client"), storedCredential: true },
      new AbortController().signal,
    );
    consent.handleResponse(1, { approved: true, clearCredential: true });
    await expect(b).resolves.toEqual({ approved: false });
  });
});
