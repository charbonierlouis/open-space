import { describe, expect, it } from "vitest";
import { countAgents, headerSummary, summaryText, teamButtonLabel } from "./header-summary";

describe("countAgents", () => {
  it("additionne les agents de tous les bureaux", () => {
    expect(countAgents({ a: [1, 2], b: [3], c: undefined })).toBe(3);
  });

  it("vaut 0 sans bureau", () => {
    expect(countAgents({})).toBe(0);
  });
});

describe("headerSummary", () => {
  it("donne le nombre d'agents", () => {
    expect(headerSummary({ ready: true, agents: 5 })).toEqual({ agents: "5 agents" });
  });

  it("accorde le singulier", () => {
    expect(headerSummary({ ready: true, agents: 1 })).toEqual({ agents: "1 agent" });
  });

  it("omet le résumé tant que les données ne sont pas prêtes", () => {
    expect(headerSummary({ ready: false, agents: 0 })).toBeNull();
  });
});

describe("summaryText", () => {
  it("donne le texte lu par les lecteurs d'écran", () => {
    expect(summaryText({ agents: "5 agents" })).toBe("5 agents");
  });
});

describe("teamButtonLabel (le résumé est le bouton « Mon équipe »)", () => {
  it("contient le texte visible, puis dit où il mène", () => {
    expect(teamButtonLabel({ agents: "5 agents" })).toBe("5 agents, Mon équipe");
  });
});
