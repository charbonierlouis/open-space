import { describe, expect, it } from "vitest";
import type { ClaudeConnector } from "@open-space/shared/domain";
import { connectorTrustOffer, trustAdapter } from "./connector-trust-composition";

const slack: ClaudeConnector = {
  name: "slack",
  scope: "user",
  removable: true,
  transport: "http",
  status: "connected",
};

describe("connectorTrustOffer : le bouton « Toujours autoriser ce connecteur » (#298)", () => {
  const offer = (over: Partial<Parameters<typeof connectorTrustOffer>[0]> = {}) =>
    connectorTrustOffer({
      tool: "mcp__slack__post_message",
      connectors: [slack],
      supported: true,
      ...over,
    });

  it("proposé pour l'outil d'un connecteur connu, avec l'implication en toutes lettres", () => {
    expect(offer()).toEqual({
      connector: "slack",
      buttonLabel: "Toujours autoriser ce connecteur",
      announcement: "Connecteur slack autorisé automatiquement",
      hint: "Les agents utiliseront slack sans vous demander, y compris pour modifier, dans toutes leurs tâches. Un accord vous sera demandé sur votre ordinateur.",
    });
  });

  it("jamais pour une version sans autorisation automatique (inférieure à 28)", () => {
    expect(offer({ supported: false })).toBeNull();
  });

  it("jamais pour un outil qui n'est pas celui d'un connecteur, ni pour un connecteur inconnu, géré ou déjà autorisé", () => {
    expect(offer({ tool: "Bash" })).toBeNull();
    expect(offer({ connectors: [] })).toBeNull();
    expect(offer({ connectors: null })).toBeNull();
    expect(offer({ connectors: [{ ...slack, scope: "managed", removable: false }] })).toBeNull();
    expect(offer({ connectors: [{ ...slack, autoAllowed: true }] })).toBeNull();
  });
});

describe("trustAdapter : l'issue du bridge devient une phrase lisible", () => {
  it("succès", async () => {
    const trust = trustAdapter(async (name, trusted) => ({ ok: true, name, trusted }));
    expect(await trust("slack")).toEqual({ ok: true });
  });

  it("refus : la phrase de la section des connecteurs", async () => {
    const trust = trustAdapter(async () => ({ ok: false, reason: "consent_refused" }));
    expect(await trust("slack")).toEqual({
      ok: false,
      message: "Autorisation de slack refusée sur votre ordinateur : rien n'a été modifié.",
    });
  });

  it("demande l'ACTIVATION", async () => {
    const asked: [string, boolean][] = [];
    await trustAdapter(async (name, trusted) => {
      asked.push([name, trusted]);
      return { ok: true, name, trusted };
    })("slack");
    expect(asked).toEqual([["slack", true]]);
  });
});
