import { describe, expect, it } from "vitest";
import { mentionedSkills, neutralizeLeadingSlash, skillTriggerNotice } from "./skill-trigger";

const SKILLS = ["jira-ticket-analysis", "deploy"];

describe("mentionedSkills : mentions `/<nom>` de skills découvertes (#209)", () => {
  it("« Lance /jira-ticket-analysis sur TS-4331 » cite la skill", () => {
    expect(mentionedSkills("Lance /jira-ticket-analysis sur TS-4331", SKILLS)).toEqual([
      "jira-ticket-analysis",
    ]);
  });

  it("début de texte, début de ligne et ponctuation finale", () => {
    expect(mentionedSkills("/deploy", SKILLS)).toEqual(["deploy"]);
    expect(mentionedSkills("titre\n/deploy.", SKILLS)).toEqual(["deploy"]);
    expect(mentionedSkills("vas-y (/deploy)", SKILLS)).toEqual([]);
    expect(mentionedSkills("fais /deploy, puis /jira-ticket-analysis", SKILLS)).toEqual([
      "deploy",
      "jira-ticket-analysis",
    ]);
  });

  it("sans doublon", () => {
    expect(mentionedSkills("/deploy puis /deploy", SKILLS)).toEqual(["deploy"]);
  });

  it("ignore un nom qui n'est pas une skill découverte", () => {
    expect(mentionedSkills("lance /inconnue", SKILLS)).toEqual([]);
    expect(mentionedSkills("lance /deploy", [])).toEqual([]);
  });

  it("ignore un chemin ou une mention collée à un mot", () => {
    expect(mentionedSkills("regarde /deploy/config", SKILLS)).toEqual([]);
    expect(mentionedSkills("regarde a/deploy", SKILLS)).toEqual([]);
    expect(mentionedSkills("regarde /deployer", SKILLS)).toEqual([]);
    expect(mentionedSkills("regarde https://x.fr/deploy", SKILLS)).toEqual([]);
  });
});

describe("skillTriggerNotice : consigne ajoutée au prompt système", () => {
  it("sans mention : aucune consigne", () => {
    expect(skillTriggerNotice([])).toBeUndefined();
  });

  it("demande d'appeler l'outil Skill avec le nom, avant de commencer", () => {
    const notice = skillTriggerNotice(["jira-ticket-analysis"]);
    expect(notice).toContain('appelle l\'outil Skill avec skill "jira-ticket-analysis"');
    expect(notice).toContain("avant de commencer");
  });

  it("une ligne par skill citée", () => {
    const notice = skillTriggerNotice(["deploy", "jira-ticket-analysis"])!;
    expect(notice).toContain('skill "deploy"');
    expect(notice).toContain('skill "jira-ticket-analysis"');
  });
});

describe("neutralizeLeadingSlash : le message envoyé au SDK ne commence jamais par `/`", () => {
  it("un prompt qui commence par `/` reçoit un préfixe", () => {
    const out = neutralizeLeadingSlash("/jira-ticket-analysis TS-4331");
    expect(out.startsWith("/")).toBe(false);
    expect(out).toContain("/jira-ticket-analysis TS-4331");
  });

  it("espaces ou lignes vides en tête avant `/` : neutralisé aussi", () => {
    expect(neutralizeLeadingSlash("  \n/deploy").trimStart().startsWith("/")).toBe(false);
    expect(neutralizeLeadingSlash("\n/deploy").startsWith("/")).toBe(false);
  });

  it("autre prompt : inchangé", () => {
    expect(neutralizeLeadingSlash("Lance /deploy")).toBe("Lance /deploy");
    expect(neutralizeLeadingSlash("")).toBe("");
  });
});
