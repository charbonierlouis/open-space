import { describe, expect, it } from "vitest";
import { MAX_SKILL_LEVELS } from "@open-space/shared/domain";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { alwaysAllow, alwaysAllowTarget, setAgentSkillLevels } from "./agent";
import { toolPolicyFor } from "./tool-policy";

const restricted = () => agentFixture({ ...toolPolicyFor(["read", "edit", "web", "commands"]) });

describe("setAgentSkillLevels (niveaux par skill, #209)", () => {
  it("pose les niveaux et date la modification, sans toucher aux outils", () => {
    const agent = restricted();
    const result = setAgentSkillLevels(
      agent,
      { "jira-ticket-analysis": "auto", deploy: "never" },
      70,
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        skillLevels: { "jira-ticket-analysis": "auto", deploy: "never" },
        allowedTools: agent.allowedTools,
        updatedAt: 70,
      },
    });
  });

  it("n'exige pas un agent restreint", () => {
    expect(setAgentSkillLevels(agentFixture(), { deploy: "auto" }, 70)).toMatchObject({
      ok: true,
      value: { skillLevels: { deploy: "auto" } },
    });
  });

  it("remplace les niveaux ; un objet vide les efface", () => {
    const agent = agentFixture({ skillLevels: { deploy: "auto" } });
    const replaced = setAgentSkillLevels(agent, { lint: "ask" }, 70);
    expect(replaced.ok && replaced.value.skillLevels).toEqual({ lint: "ask" });
    const cleared = setAgentSkillLevels(agent, {}, 70);
    expect(cleared.ok && cleared.value).not.toHaveProperty("skillLevels");
  });

  it("refuse le CEO (ceo_locked)", () => {
    expect(
      setAgentSkillLevels(agentFixture({ kind: "ceo" }), { deploy: "auto" }, 70),
    ).toMatchObject({ ok: false, error: { code: "ceo_locked" } });
  });

  it("refuse un niveau inconnu, un nom invalide et trop de niveaux", () => {
    expect(setAgentSkillLevels(agentFixture(), { deploy: "always" }, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "skillLevels.deploy" },
    });
    for (const name of ["Deploy!", "../x", "a:b", ""]) {
      expect(setAgentSkillLevels(agentFixture(), { [name]: "auto" }, 70)).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "skillLevels" },
      });
    }
    const many = Object.fromEntries(
      Array.from({ length: MAX_SKILL_LEVELS + 1 }, (_, index) => [`s${index}`, "ask"]),
    );
    expect(setAgentSkillLevels(agentFixture(), many, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "skillLevels" },
    });
  });
});

describe("« Toujours autoriser » d'une skill (#209)", () => {
  const input = { skill: "jira-ticket-analysis" };

  it("la cible est la skill, même pour un agent non restreint", () => {
    expect(alwaysAllowTarget(agentFixture(), "Skill", input)).toEqual({
      ok: true,
      value: { kind: "skill", skill: "jira-ticket-analysis", level: "auto" },
    });
  });

  it("accepte le nom qualifié par le plugin de l'espace de travail", () => {
    expect(
      alwaysAllowTarget(agentFixture(), "Skill", { skill: "open-space-workspace:deploy" }),
    ).toMatchObject({ ok: true, value: { kind: "skill", skill: "deploy" } });
  });

  it("alwaysAllow passe la skill en auto sans toucher aux autres", () => {
    const agent = agentFixture({ skillLevels: { deploy: "ask" } });
    const result = alwaysAllow(agent, "Skill", input, 70);
    expect(result).toMatchObject({
      ok: true,
      value: {
        grant: { kind: "skill", skill: "jira-ticket-analysis", level: "auto" },
        agent: { skillLevels: { deploy: "ask", "jira-ticket-analysis": "auto" }, updatedAt: 70 },
      },
    });
  });

  it("refuse une skill réglée sur « Jamais »", () => {
    const agent = agentFixture({ skillLevels: { "jira-ticket-analysis": "never" } });
    expect(alwaysAllowTarget(agent, "Skill", input)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
    expect(alwaysAllow(agent, "Skill", input, 70).ok).toBe(false);
  });

  it("refuse une entrée sans skill valide", () => {
    for (const bad of [undefined, {}, { skill: "../x" }, { skill: 3 }, { skill: "autre:deploy" }]) {
      expect(alwaysAllowTarget(agentFixture(), "Skill", bad)).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "tool" },
      });
    }
  });

  it("refuse le CEO", () => {
    expect(alwaysAllowTarget(agentFixture({ kind: "ceo" }), "Skill", input)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });
});
