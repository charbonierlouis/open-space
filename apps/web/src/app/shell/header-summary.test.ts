import { describe, expect, it } from "vitest";
import { countAgents, headerSummary, summaryText } from "./header-summary";

describe("countAgents", () => {
  it("additionne les agents de tous les bureaux", () => {
    expect(countAgents({ a: [1, 2], b: [3], c: undefined })).toBe(3);
  });

  it("vaut 0 sans bureau", () => {
    expect(countAgents({})).toBe(0);
  });
});

describe("headerSummary", () => {
  it("n'invente rien : sans information d'activité, seul le nombre d'agents est affiché", () => {
    expect(headerSummary({ ready: true, agents: 5, working: null })).toEqual({
      working: null,
      agents: "5 agents",
    });
  });

  it("ajoute « N au travail » quand l'information existe", () => {
    expect(headerSummary({ ready: true, agents: 5, working: 2 })).toEqual({
      working: "2 au travail",
      agents: "5 agents",
    });
  });

  it("accorde le singulier", () => {
    expect(headerSummary({ ready: true, agents: 1, working: 1 })).toEqual({
      working: "1 au travail",
      agents: "1 agent",
    });
  });

  it("omet le résumé tant que les données ne sont pas prêtes", () => {
    expect(headerSummary({ ready: false, agents: 0, working: null })).toBeNull();
  });
});

describe("summaryText", () => {
  it("assemble les deux parties", () => {
    expect(summaryText({ working: "2 au travail", agents: "5 agents" })).toBe(
      "2 au travail · 5 agents",
    );
  });

  it("n'affiche que les agents sans activité connue", () => {
    expect(summaryText({ working: null, agents: "5 agents" })).toBe("5 agents");
  });
});
