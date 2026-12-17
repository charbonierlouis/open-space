import { SKILL_NEVER_MESSAGE } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  skills: ["jira-ticket-analysis", "deploy"],
  ...over,
});
const call = (p: ToolPolicy, skill: unknown) => decideToolUse(p, "Skill", safe, { skill });

describe("decideToolUse : outil Skill d'une skill de l'espace de travail (#209)", () => {
  it("sans réglage : demandée", () => {
    expect(call(policy(), "jira-ticket-analysis")).toEqual({ decision: "ask" });
  });

  it("auto : exécutée sans demande", () => {
    const p = policy({ skillLevels: { "jira-ticket-analysis": "auto" } });
    expect(call(p, "jira-ticket-analysis")).toEqual({ decision: "none" });
  });

  it("auto : nom qualifié par le plugin ou précédé de `/` reconnu aussi", () => {
    const p = policy({ skillLevels: { "jira-ticket-analysis": "auto" } });
    expect(call(p, "open-space-workspace:jira-ticket-analysis")).toEqual({ decision: "none" });
    expect(call(p, "/jira-ticket-analysis")).toEqual({ decision: "none" });
  });

  it("never : refus définitif avec le message dédié, sans demande", () => {
    const p = policy({ skillLevels: { deploy: "never" } });
    expect(call(p, "deploy")).toEqual({ decision: "deny", reason: SKILL_NEVER_MESSAGE });
  });

  it("ask explicite : demandée", () => {
    expect(call(policy({ skillLevels: { deploy: "ask" } }), "deploy")).toEqual({
      decision: "ask",
    });
  });

  it("une skill auto ne rend pas les autres automatiques", () => {
    const p = policy({ skillLevels: { "jira-ticket-analysis": "auto" } });
    expect(call(p, "deploy")).toEqual({ decision: "ask" });
  });

  it("skill qui n'est pas de la session, nom invalide, plugin tiers, entrée absente : demandée", () => {
    const p = policy({ skillLevels: { inconnue: "auto", autre: "auto" } });
    expect(call(p, "inconnue")).toEqual({ decision: "ask" });
    expect(call(p, "../x")).toEqual({ decision: "ask" });
    expect(call(p, "autre-plugin:deploy")).toEqual({ decision: "ask" });
    expect(call(p, 42)).toEqual({ decision: "ask" });
    expect(decideToolUse(p, "Skill", safe)).toEqual({ decision: "ask" });
    expect(decideToolUse(p, "Skill", safe, null)).toEqual({ decision: "ask" });
  });

  it("session sans skill : demandée, même avec un niveau auto réglé", () => {
    const p = policy({ skills: undefined, skillLevels: { deploy: "auto" } });
    expect(call(p, "deploy")).toEqual({ decision: "ask" });
  });

  it("Skill dans allowedTools ne rend pas une skill never permise", () => {
    const p = policy({ allowedTools: ["Skill"], skillLevels: { deploy: "never" } });
    expect(call(p, "deploy")).toEqual({ decision: "deny", reason: SKILL_NEVER_MESSAGE });
  });

  it("liste d outils demandables fermée : Skill reste un outil de fonctionnement, son niveau s applique", () => {
    const p = policy({ requestableTools: [], skillLevels: { deploy: "auto" } });
    // `Skill` est un outil de fonctionnement : jamais interdit ; le niveau s'applique.
    expect(call(p, "deploy")).toEqual({ decision: "none" });
  });
});
