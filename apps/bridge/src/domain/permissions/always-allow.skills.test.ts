import { describe, expect, it } from "vitest";
import { alwaysAllowRaise } from "./always-allow";

const base = {
  connectorServers: [],
  allowedTools: ["Read"],
  toolApproval: "ask_always" as const,
  tool: "Skill",
  skills: ["jira-ticket-analysis", "deploy"],
};

describe("alwaysAllowRaise : appel de Skill (#209)", () => {
  it("skill de la session : relevée", () => {
    expect(alwaysAllowRaise({ ...base, input: { skill: "jira-ticket-analysis" } })).toEqual({
      kind: "skill",
      skill: "jira-ticket-analysis",
    });
  });

  it("nom qualifié par le plugin : relevée sous son nom nu", () => {
    expect(alwaysAllowRaise({ ...base, input: { skill: "open-space-workspace:deploy" } })).toEqual({
      kind: "skill",
      skill: "deploy",
    });
  });

  it("skill sur « never » : simple accord", () => {
    expect(
      alwaysAllowRaise({
        ...base,
        skillLevels: { deploy: "never" },
        input: { skill: "deploy" },
      }),
    ).toBeUndefined();
  });

  it("skill déjà en ask : relevée", () => {
    expect(
      alwaysAllowRaise({ ...base, skillLevels: { deploy: "ask" }, input: { skill: "deploy" } }),
    ).toEqual({ kind: "skill", skill: "deploy" });
  });

  it("skill qui n'est pas de la session, entrée absente ou invalide : simple accord", () => {
    expect(alwaysAllowRaise({ ...base, input: { skill: "inconnue" } })).toBeUndefined();
    expect(alwaysAllowRaise({ ...base, input: { skill: "autre:deploy" } })).toBeUndefined();
    expect(alwaysAllowRaise({ ...base, input: {} })).toBeUndefined();
    expect(alwaysAllowRaise({ ...base })).toBeUndefined();
    expect(
      alwaysAllowRaise({ ...base, skills: undefined, input: { skill: "deploy" } }),
    ).toBeUndefined();
  });
});
