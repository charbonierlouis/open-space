/**
 * Skills de l'espace de travail (#209, protocole v22) : nom de skill, lecture de l'entrée de l'outil
 * `Skill`, niveaux par skill d'un agent. Une seule écriture, appliquée à l'identique par le site
 * (offre de « Toujours autoriser », fiche de l'agent) et par le bridge (garde, validation de
 * `task.assign`).
 */
import { describe, expect, it } from "vitest";
import {
  MAX_SKILL_LEVELS,
  MAX_SKILL_NAME_LENGTH,
  SKILL_LEVELS,
  SKILL_NEVER_MESSAGE,
  SKILL_TOOL_NAME,
  WORKSPACE_SKILLS_PLUGIN_NAME,
  isSkillLevel,
  isSkillName,
  skillLevelOf,
  skillNameOfToolInput,
} from "./index";

describe("nom de skill (#209)", () => {
  it("accepte un nom en kebab-case minuscule", () => {
    for (const name of ["jira-ticket-analysis", "pdf", "a1", "release-notes-v2"]) {
      expect(isSkillName(name)).toBe(true);
    }
  });

  it("borne la longueur à MAX_SKILL_NAME_LENGTH", () => {
    expect(MAX_SKILL_NAME_LENGTH).toBe(64);
    expect(isSkillName("a".repeat(MAX_SKILL_NAME_LENGTH))).toBe(true);
    expect(isSkillName("a".repeat(MAX_SKILL_NAME_LENGTH + 1))).toBe(false);
  });

  it("refuse tout nom qui pourrait sortir d'un dossier ou tromper une recherche", () => {
    for (const name of [
      "",
      "..",
      ".",
      "../etc",
      "a/b",
      "a\\b",
      "Jira",
      "jira_ticket",
      "-jira",
      "jira-",
      "jira--ticket",
      "jira ticket",
      "__proto__",
      "plugin:skill",
      "/jira",
      "jira\n",
    ]) {
      expect(isSkillName(name)).toBe(false);
    }
  });

  it("refuse une valeur qui n'est pas une chaîne", () => {
    for (const value of [undefined, null, 1, {}, ["pdf"]]) expect(isSkillName(value)).toBe(false);
  });
});

describe("skillNameOfToolInput (#209)", () => {
  it("l'outil Skill du SDK porte le nom dans `skill`", () => {
    expect(SKILL_TOOL_NAME).toBe("Skill");
    expect(skillNameOfToolInput({ skill: "jira-ticket-analysis" })).toBe("jira-ticket-analysis");
    expect(skillNameOfToolInput({ skill: "jira-ticket-analysis", args: "TS-4331" })).toBe(
      "jira-ticket-analysis",
    );
  });

  it("nom qualifié par le plugin des skills de l'espace de travail : le nom nu", () => {
    expect(WORKSPACE_SKILLS_PLUGIN_NAME).toBe("open-space-workspace");
    expect(skillNameOfToolInput({ skill: `${WORKSPACE_SKILLS_PLUGIN_NAME}:pdf` })).toBe("pdf");
  });

  it("une barre oblique de commande en tête est tolérée", () => {
    expect(skillNameOfToolInput({ skill: "/jira-ticket-analysis" })).toBe("jira-ticket-analysis");
    expect(skillNameOfToolInput({ skill: `/${WORKSPACE_SKILLS_PLUGIN_NAME}:pdf` })).toBe("pdf");
  });

  it("skill d'un autre plugin ou d'un serveur MCP : aucun nom (jamais confondue)", () => {
    for (const skill of ["other-plugin:pdf", ":pdf", "open-space-workspace:", "a:b:c"]) {
      expect(skillNameOfToolInput({ skill })).toBeUndefined();
    }
  });

  it("entrée mal formée ou nom invalide : aucun nom", () => {
    for (const input of [
      undefined,
      null,
      "jira-ticket-analysis",
      ["jira-ticket-analysis"],
      {},
      { skill: 42 },
      { command: "jira-ticket-analysis" },
      { skill: "" },
      { skill: "//pdf" },
      { skill: " pdf" },
      { skill: "Jira" },
      { skill: "../pdf" },
      { skill: "a".repeat(MAX_SKILL_NAME_LENGTH + 1) },
    ]) {
      expect(skillNameOfToolInput(input)).toBeUndefined();
    }
  });

  it("ne lit que la propriété propre `skill`", () => {
    const inherited = Object.create({ skill: "pdf" }) as object;
    expect(skillNameOfToolInput(inherited)).toBeUndefined();
  });
});

describe("niveaux par skill (#209)", () => {
  it("même vocabulaire que la fiche : Jamais, Demander, Automatique", () => {
    expect(SKILL_LEVELS).toEqual(["never", "ask", "auto"]);
    for (const level of SKILL_LEVELS) expect(isSkillLevel(level)).toBe(true);
    for (const value of ["always", "", undefined, null, 1]) expect(isSkillLevel(value)).toBe(false);
  });

  it("borne le nombre de niveaux d'un agent", () => {
    expect(MAX_SKILL_LEVELS).toBe(64);
  });

  it("sans réglage, chaque appel est demandé", () => {
    expect(skillLevelOf(undefined, "pdf")).toBe("ask");
    expect(skillLevelOf({}, "pdf")).toBe("ask");
    expect(skillLevelOf({ other: "auto" }, "pdf")).toBe("ask");
  });

  it("niveau réglé : appliqué", () => {
    expect(skillLevelOf({ pdf: "auto" }, "pdf")).toBe("auto");
    expect(skillLevelOf({ pdf: "never" }, "pdf")).toBe("never");
    expect(skillLevelOf({ pdf: "ask" }, "pdf")).toBe("ask");
  });

  it("propriétés propres seulement, valeur inconnue = défaut", () => {
    expect(skillLevelOf({}, "constructor")).toBe("ask");
    expect(skillLevelOf(JSON.parse('{"__proto__":"auto"}') as never, "__proto__")).toBe("ask");
    expect(skillLevelOf({ pdf: "always" } as never, "pdf")).toBe("ask");
  });

  it("message de refus d'une skill « Jamais », sans gabarit", () => {
    expect(SKILL_NEVER_MESSAGE).toMatch(/Jamais/);
    expect(SKILL_NEVER_MESSAGE).not.toMatch(/\$\{|%s/);
  });
});
