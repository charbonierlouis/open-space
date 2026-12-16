import { describe, expect, it, vi } from "vitest";
import { alwaysAllowAndAnswer } from "./always-allow-flow";
import type { AlwaysAllowOffer } from "./always-allow-view";

const offer: AlwaysAllowOffer = {
  kind: "connector",
  connectorId: "atlassian",
  scope: "Connecteur Atlassian",
  announcement: "Connecteur Atlassian réglé sur Automatique",
  hint: "x",
};

describe("alwaysAllowAndAnswer : enregistrer le droit, puis répondre « autoriser » (#207)", () => {
  it("succès : le droit est enregistré, la demande autorisée, le résultat annoncé", async () => {
    const order: string[] = [];
    const alwaysAllow = vi.fn(async () => {
      order.push("droit");
      return { ok: true } as const;
    });
    const answer = vi.fn(() => {
      order.push("réponse");
      return true;
    });
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId: "a1",
      tool: "mcp__atlassian__getJiraIssue",
      alwaysAllow,
      answer,
    });
    expect(alwaysAllow).toHaveBeenCalledWith("a1", "mcp__atlassian__getJiraIssue");
    expect(order).toEqual(["droit", "réponse"]);
    expect(outcome).toEqual({
      status: "done",
      announcement: "Connecteur Atlassian réglé sur Automatique",
    });
  });

  it("échec de l'enregistrement : la demande reste ouverte (aucune réponse), l'erreur est annoncée", async () => {
    const answer = vi.fn(() => true);
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId: "a1",
      tool: "mcp__atlassian__x",
      alwaysAllow: async () => ({ ok: false, message: "Le serveur n'a pas répondu." }),
      answer,
    });
    expect(answer).not.toHaveBeenCalled();
    expect(outcome).toEqual({
      status: "failed",
      announcement:
        "« Toujours autoriser » n'a pas été enregistré : Le serveur n'a pas répondu. La demande reste ouverte.",
    });
  });

  it("droit enregistré mais réponse non transmise (ordinateur hors ligne) : dit les deux", async () => {
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId: "a1",
      tool: "mcp__atlassian__x",
      alwaysAllow: async () => ({ ok: true }),
      answer: () => false,
    });
    expect(outcome.status).toBe("not_sent");
    expect(outcome.announcement).toContain("Connecteur Atlassian réglé sur Automatique");
    expect(outcome.announcement).toMatch(/réponse n'a pas pu être envoyée/);
  });
});
