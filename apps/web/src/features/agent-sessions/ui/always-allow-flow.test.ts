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
      sessionRaised: true,
      stillPending: () => true,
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
      sessionRaised: true,
      stillPending: () => true,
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
      sessionRaised: true,
      stillPending: () => true,
    });
    expect(outcome.status).toBe("not_sent");
    expect(outcome.announcement).toContain("Connecteur Atlassian réglé sur Automatique");
    expect(outcome.announcement).toMatch(/réponse n'a pas pu être envoyée/);
  });

  it("bridge < 21 et connecteur : le droit est enregistré, pris en compte après la mise à jour", async () => {
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId: "a1",
      tool: "mcp__atlassian__x",
      alwaysAllow: async () => ({ ok: true }),
      answer: () => true,
      sessionRaised: false,
      stillPending: () => true,
    });
    expect(outcome).toEqual({
      status: "done",
      announcement:
        "Connecteur Atlassian réglé sur Automatique (pris en compte après la mise à jour de l'application)",
    });
  });

  it("bridge < 21 et capacité : message inchangé (le droit s'applique à la prochaine tâche)", async () => {
    const outcome = await alwaysAllowAndAnswer({
      offer: {
        kind: "capability",
        capability: "commands",
        scope: "Lancer des commandes",
        announcement: "Lancer des commandes réglé sur Automatique",
        hint: "x",
      },
      agentId: "a1",
      tool: "Bash",
      alwaysAllow: async () => ({ ok: true }),
      answer: () => true,
      sessionRaised: false,
      stillPending: () => true,
    });
    expect(outcome.announcement).toBe("Lancer des commandes réglé sur Automatique");
  });

  it("la demande n'attend plus à la fin de l'enregistrement : aucune réponse, le droit est dit enregistré", async () => {
    const answer = vi.fn(() => true);
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId: "a1",
      tool: "mcp__atlassian__x",
      alwaysAllow: async () => ({ ok: true }),
      answer,
      sessionRaised: true,
      stillPending: () => false,
    });
    expect(answer).not.toHaveBeenCalled();
    expect(outcome.status).toBe("gone");
    expect(outcome.announcement).toBe(
      "Connecteur Atlassian réglé sur Automatique, mais la demande n'attendait plus.",
    );
  });

  it("l'état de la demande est relu après l'enregistrement, pas avant", async () => {
    let pending = true;
    const outcome = await alwaysAllowAndAnswer({
      offer,
      agentId: "a1",
      tool: "mcp__atlassian__x",
      alwaysAllow: async () => {
        pending = false;
        return { ok: true };
      },
      answer: () => true,
      sessionRaised: true,
      stillPending: () => pending,
    });
    expect(outcome.status).toBe("gone");
  });
});

describe("alwaysAllowAndAnswer : une skill (#209)", () => {
  it("transmet le nom de la skill à l'enregistrement, puis répond", async () => {
    const skillOffer: AlwaysAllowOffer = {
      kind: "skill",
      skill: "jira-ticket-analysis",
      scope: "Skill jira-ticket-analysis",
      announcement: "Skill jira-ticket-analysis réglée sur Automatique",
      hint: "x",
    };
    const alwaysAllow = vi.fn(async () => ({ ok: true }) as const);
    const outcome = await alwaysAllowAndAnswer({
      offer: skillOffer,
      agentId: "a1",
      tool: "Skill",
      alwaysAllow,
      answer: () => true,
      sessionRaised: true,
      stillPending: () => true,
    });
    expect(alwaysAllow).toHaveBeenCalledWith("a1", "Skill", "jira-ticket-analysis");
    expect(outcome).toEqual({
      status: "done",
      announcement: "Skill jira-ticket-analysis réglée sur Automatique",
    });
  });
});
