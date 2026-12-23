import { CAPABILITY_TOOLS, READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { hireAgent } from "./agent";
import { AGENT_COLORS } from "./agent-palette";
import {
  createCustomProfile,
  customProfileToRecruitment,
  type CustomProfileDraft,
} from "./custom-profile";
import { toTaskAssignment } from "./dispatch";
import { hireDraftOf, profileCapabilities } from "./recruitment-catalogue";

const draft: CustomProfileDraft = {
  name: "Léa",
  jobTitle: "Relectrice de textes",
  instructions: "Tu relis les textes et tu signales les fautes.",
  capabilities: ["read"],
  model: "sonnet",
  color: AGENT_COLORS[0]!,
};
const creation = { id: "p1", now: 5 };

describe("createCustomProfile : validation", () => {
  it("crée un profil valide, texte rogné", () => {
    const result = createCustomProfile(creation, { ...draft, name: "  Léa  " });
    expect(result).toMatchObject({ ok: true, value: { id: "p1", name: "Léa", createdAt: 5 } });
  });

  it.each([
    ["name", { name: "  " }],
    ["name", { name: "x".repeat(81) }],
    ["jobTitle", { jobTitle: "" }],
    ["instructions", { instructions: " " }],
    ["instructions", { instructions: "x".repeat(4001) }],
    ["capabilities", { capabilities: [] }],
    ["capabilities", { capabilities: ["teleport" as never] }],
    ["color", { color: "#123456" }],
    ["model", { model: "turbo" as never }],
  ])("refuse %s invalide", (field, change) => {
    const result = createCustomProfile(creation, { ...draft, ...change });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field } });
  });

  it("refuse une capacité en double, comme la restriction d'un agent", () => {
    const result = createCustomProfile(creation, { ...draft, capabilities: ["read", "read"] });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "capabilities" } });
  });
});

describe("customProfileToRecruitment", () => {
  const profile = (capabilities: CustomProfileDraft["capabilities"]) => {
    const created = createCustomProfile(creation, { ...draft, capabilities });
    if (!created.ok) throw new Error("profil attendu valide");
    return customProfileToRecruitment(created.value);
  };

  it("devient un profil de catalogue « créé par vous » avec son modèle (conseillé et embauché)", () => {
    const recruitment = profile(["read", "edit"]);
    expect(recruitment).toMatchObject({
      id: "p1",
      category: "custom",
      createdByUser: true,
      jobTitle: "Relectrice de textes",
      draft: {
        name: "Léa",
        role: "Relectrice de textes",
        systemPrompt: draft.instructions,
        model: "sonnet",
        appearance: { color: AGENT_COLORS[0] },
      },
      recommendedModel: "sonnet",
    });
    expect(recruitment.draft.allowedTools).toEqual([...READ_ONLY_TOOLS]);
    expect(recruitment.capabilities).toEqual(["read", "edit"]);
    expect(recruitment.draft.requestableTools).toEqual([...CAPABILITY_TOOLS.edit]);
  });

  it("un profil en lecture seule n'a aucun outil à demander (tout le reste est interdit)", () => {
    expect(profile(["read"]).draft.requestableTools).toEqual([]);
  });

  it("les capacités affichées demandent avant, sauf la lecture", () => {
    expect(profileCapabilities(profile(["read", "edit", "web", "commands"]))).toEqual([
      { kind: "read", asksFirst: false },
      { kind: "edit", asksFirst: true },
      { kind: "web", asksFirst: true },
      { kind: "commands", asksFirst: true },
    ]);
  });

  it("l'agent embauché envoie ses consignes et ses seules capacités de lecture au bridge", () => {
    const hired = hireAgent(
      { id: "a1", now: 1 },
      hireDraftOf(profile(["read", "commands"])),
      officeFixture(),
    );
    if (!hired.ok) throw new Error("embauche attendue");
    const assignment = toTaskAssignment(taskFixture(), hired.value, officeFixture(), "att", []);
    expect(assignment.agent.systemPrompt).toBe(draft.instructions);
    expect(assignment.agent.allowedTools).toEqual([...READ_ONLY_TOOLS]);
    expect(assignment.agent.requestableTools).toEqual([...CAPABILITY_TOOLS.commands]);
    expect(assignment.agent.toolApproval).toBe("ask_always");
    expect(assignment.agent.model).toBe("sonnet");
  });
});

describe("customProfileToRecruitment : description", () => {
  it("coupe par caractère : jamais au milieu d'un emoji", () => {
    const created = createCustomProfile(creation, { ...draft, instructions: "😀".repeat(141) });
    if (!created.ok) throw new Error("profil attendu valide");
    const { description } = customProfileToRecruitment(created.value);
    expect(description).toBe(`${"😀".repeat(140)}…`);
  });

  it("montre le nom à la place de {{nom}}, les consignes embauchées gardent la variable (#271)", () => {
    const instructions = "Tu es {{nom}}, rédactrice.";
    const created = createCustomProfile(creation, { ...draft, instructions });
    if (!created.ok) throw new Error("profil attendu valide");
    const recruitment = customProfileToRecruitment(created.value);
    expect(recruitment.description).toBe("Tu es Léa, rédactrice.");
    expect(recruitment.draft.systemPrompt).toBe(instructions);
  });

  it("remplace {{nom}} avant de couper : jamais de variable tronquée (#271)", () => {
    const instructions = `${"x".repeat(137)}{{nom}} et la suite`;
    const created = createCustomProfile(creation, { ...draft, instructions });
    if (!created.ok) throw new Error("profil attendu valide");
    expect(customProfileToRecruitment(created.value).description).toBe(`${"x".repeat(137)}Léa…`);
  });
});

describe("modèle d'un profil", () => {
  it("un profil « par défaut » embauche avec le modèle vide", () => {
    const created = createCustomProfile(creation, { ...draft, model: "default" });
    if (!created.ok) throw new Error("profil attendu valide");
    const recruitment = customProfileToRecruitment(created.value);
    expect(recruitment.draft.model).toBe("");
    expect(recruitment.recommendedModel).toBe("default");
  });
});
