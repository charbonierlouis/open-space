import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { hireAgent, updateAgent, type Agent } from "./agent";
import { renderAgentPrompt } from "./agent-prompt";
import { toTaskAssignment } from "./dispatch";
import { findRecruitmentProfile, hireDraftOf } from "./recruitment-catalogue";

/** Prompt que reçoit la prochaine session de l'agent. */
const sessionPrompt = (agent: Agent): string =>
  toTaskAssignment(taskFixture(), agent, officeFixture(), "att-1", []).agent.systemPrompt;

const rename = (agent: Agent, name: string): Agent => {
  const renamed = updateAgent(agent, { name }, 9);
  if (!renamed.ok) throw new Error("renommage attendu");
  return renamed.value;
};

const recruited = (): Agent => {
  const profile = findRecruitmentProfile("backend-developer");
  if (!profile) throw new Error("profil attendu");
  const hired = hireAgent({ id: "agent-1", now: 1 }, hireDraftOf(profile), null);
  if (!hired.ok) throw new Error("embauche attendue");
  return hired.value;
};

describe("renderAgentPrompt : le nom de l'agent dans ses consignes (#271)", () => {
  it("remplace {{nom}} par le nom de l'agent", () => {
    expect(renderAgentPrompt({ name: "Max", systemPrompt: "Tu es {{nom}}, dev." })).toBe(
      "Tu es Max, dev.",
    );
  });

  it("remplace toutes les occurrences", () => {
    expect(
      renderAgentPrompt({ name: "Max", systemPrompt: "{{nom}} signe « {{nom}} ». {{nom}}" }),
    ).toBe("Max signe « Max ». Max");
  });

  it("laisse un prompt sans {{nom}} inchangé", () => {
    for (const systemPrompt of ["", "Tu es Ada.", "{{autre}} {nom} {{ nom }}"]) {
      expect(renderAgentPrompt({ name: "Max", systemPrompt })).toBe(systemPrompt);
    }
  });

  it.each(["$&", "$1", "$$", "$`", "{{", "{{nom}}", "a\\b"])(
    "insère littéralement le nom %s",
    (name) => {
      expect(renderAgentPrompt({ name, systemPrompt: "<{{nom}}|{{nom}}>" })).toBe(
        `<${name}|${name}>`,
      );
    },
  );
});

describe("agent renommé : prompt de sa prochaine session (#271)", () => {
  it("un agent du catalogue renommé « Max » se présente comme Max", () => {
    expect(sessionPrompt(recruited())).toMatch(/^Tu es Basile, /);
    const prompt = sessionPrompt(rename(recruited(), "Max"));
    expect(prompt).toMatch(/^Tu es Max, /);
    expect(prompt).not.toContain("Basile");
    expect(prompt).not.toContain("{{nom}}");
  });

  it("après deux renommages, seul le dernier nom apparaît", () => {
    const prompt = sessionPrompt(rename(rename(recruited(), "Max"), "Zoé"));
    expect(prompt).toMatch(/^Tu es Zoé, /);
    expect(prompt).not.toMatch(/Max|Basile/);
  });

  it("le prompt enregistré garde {{nom}} : c'est lui que la fiche affiche", () => {
    const agent = recruited();
    expect(agent.systemPrompt).toMatch(/^Tu es {{nom}}, /);
    expect(rename(agent, "Max").systemPrompt).toBe(agent.systemPrompt);
  });

  it("un prompt personnalisé sans {{nom}} n'est pas modifié par le renommage", () => {
    const agent = rename(agentFixture({ systemPrompt: "Tu es Ada." }), "Max");
    expect(agent.systemPrompt).toBe("Tu es Ada.");
    expect(sessionPrompt(agent)).toBe("Tu es Ada.");
  });
});
