import { describe, expect, it } from "vitest";
import { WorkflowSession } from "./workflow-session";

describe("WorkflowSession (#213)", () => {
  it("expose les budgets restants au démarrage", () => {
    const session = new WorkflowSession(2, 5);
    expect([session.remainingCreations, session.remainingStarts]).toEqual([2, 5]);
  });

  it("chaque création et chaque lancement décompte ; au budget nul, rien n'est décompté", () => {
    const session = new WorkflowSession(1, 1);
    expect(session.spendCreation()).toBe(true);
    expect(session.spendCreation()).toBe(false);
    expect(session.spendStart()).toBe(true);
    expect(session.spendStart()).toBe(false);
    expect([session.remainingCreations, session.remainingStarts]).toEqual([0, 0]);
  });

  it("les deux budgets sont indépendants", () => {
    const session = new WorkflowSession(0, 3);
    expect(session.spendCreation()).toBe(false);
    expect(session.spendStart()).toBe(true);
    expect(session.remainingStarts).toBe(2);
  });

  it("budgets négatifs ou fractionnaires : ramenés à des entiers positifs ou nuls", () => {
    const session = new WorkflowSession(-1, 2.9);
    expect([session.remainingCreations, session.remainingStarts]).toEqual([0, 2]);
  });

  it("mémorise les workflows créés pendant la session, dans l'ordre", () => {
    const session = new WorkflowSession(2, 5);
    session.recordCreated("w8", "Premier");
    session.recordCreated("w9", "Second");
    expect(session.created).toEqual([
      { workflowId: "w8", name: "Premier" },
      { workflowId: "w9", name: "Second" },
    ]);
  });

  it("rend une création ou un lancement décompté, sans dépasser le budget initial", () => {
    const session = new WorkflowSession(2, 3);
    session.spendCreation();
    session.spendStart();
    session.refundCreation();
    session.refundStart();
    expect(session.remainingCreations).toBe(2);
    expect(session.remainingStarts).toBe(3);
    session.refundCreation();
    session.refundStart();
    expect(session.remainingCreations).toBe(2);
    expect(session.remainingStarts).toBe(3);
  });
});
