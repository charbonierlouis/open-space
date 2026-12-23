import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { duplicateAgent, type Agent, type AgentDuplication } from "./agent";
import { AGENT_COLORS, proposeAgentColor } from "./agent-palette";

const source = (override: Partial<Agent> = {}): Agent =>
  agentFixture({
    id: "source",
    profileId: "reviewer",
    name: "Rose",
    role: "Code reviewer",
    systemPrompt: "Tu es {{nom}}.",
    allowedTools: ["Read", "Grep"],
    requestableTools: ["Bash"],
    toolApproval: "auto_read_only",
    skillLevels: { "code-review": "auto" },
    model: "opus",
    officeId: "office-1",
    appearance: { color: "#8b5cf6" },
    toolAccess: { mode: "explicit", toolIds: ["docs", "browser"] },
    createdAt: 5,
    updatedAt: 6,
    ...override,
  });

const office = { id: "office-2", kind: "standard" as const };
const officeToolIds = ["browser", "docs", "autre"];
const choices: AgentDuplication = { name: "  Alice ", color: "#3B82F6" };

const duplicate = (
  from: Agent = source(),
  given: Partial<AgentDuplication> = {},
  into: { id: string; kind: "standard" | "ceo" } = office,
  tools: readonly string[] = officeToolIds,
) => duplicateAgent({ id: "copy", now: 100 }, from, { ...choices, ...given }, into, tools);

const copyOf = (result: ReturnType<typeof duplicate>): Agent => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("duplicateAgent : ce qui est copié (#444)", () => {
  it("copie le rôle, les consignes brutes, les droits et la façon de travailler", () => {
    expect(copyOf(duplicate())).toEqual({
      id: "copy",
      kind: "hired",
      profileId: null,
      name: "Alice",
      role: "Code reviewer",
      systemPrompt: "Tu es {{nom}}.",
      allowedTools: ["Read", "Grep"],
      requestableTools: ["Bash"],
      toolApproval: "auto_read_only",
      skillLevels: { "code-review": "auto" },
      model: "opus",
      officeId: "office-2",
      appearance: { color: "#3b82f6" },
      toolAccess: { mode: "explicit", toolIds: ["docs", "browser"] },
      createdAt: 100,
      updatedAt: 100,
    });
  });

  it("ne partage aucune référence modifiable avec la source", () => {
    const from = source();
    const copy = copyOf(duplicate(from));
    expect(copy.allowedTools).not.toBe(from.allowedTools);
    expect(copy.requestableTools).not.toBe(from.requestableTools);
    expect(copy.skillLevels).not.toBe(from.skillLevels);
    expect(copy.appearance).not.toBe(from.appearance);
    expect(copy.toolAccess).not.toBe(from.toolAccess);
    expect(from).toEqual(source());
  });

  it("prend le modèle choisi, y compris celui du compte", () => {
    expect(copyOf(duplicate(source(), { model: "sonnet" })).model).toBe("sonnet");
    expect(copyOf(duplicate(source(), { model: "" })).model).toBe("");
  });

  it("retire les outils que le bureau n'offre pas", () => {
    expect(copyOf(duplicate(source(), {}, office, ["docs"])).toolAccess).toEqual({
      mode: "explicit",
      toolIds: ["docs"],
    });
  });

  it("garde inherit tel quel", () => {
    const from = source({ toolAccess: { mode: "inherit" } });
    expect(copyOf(duplicate(from, {}, office, [])).toolAccess).toEqual({ mode: "inherit" });
  });

  it("applique l'accès choisi s'il reste dans ce que le bureau offre, sinon le refuse", () => {
    const chosen = { mode: "explicit" as const, toolIds: ["autre"] };
    expect(copyOf(duplicate(source(), { toolAccess: chosen })).toolAccess).toEqual(chosen);
    expect(duplicate(source(), { toolAccess: chosen }, office, ["docs"])).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "toolIds" },
    });
  });
});

describe("duplicateAgent : refus (#444)", () => {
  it.each([
    ["", "name"],
    ["   ", "name"],
    ["a".repeat(81), "name"],
  ])("nom « %s » invalide", (name, field) => {
    expect(duplicate(source(), { name })).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
  });

  it("couleur et modèle invalides", () => {
    expect(duplicate(source(), { color: "bleu" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "appearance.color" },
    });
    expect(duplicate(source(), { model: "gpt" })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "model" },
    });
  });

  it("refuse le CEO (ceo_locked)", () => {
    expect(duplicate(source({ kind: "ceo" }))).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
  });

  it("refuse un agent sans profil de boutique (agent_not_duplicable)", () => {
    expect(duplicate(source({ profileId: null }))).toMatchObject({
      ok: false,
      error: { code: "agent_not_duplicable" },
    });
  });

  it("refuse un agent non restreint, en le nommant", () => {
    const { requestableTools: _none, ...legacy } = source();
    void _none;
    expect(duplicate(legacy)).toEqual({
      ok: false,
      error: {
        code: "agent_not_restricted",
        message: "Restreignez d'abord Rose dans sa fiche.",
      },
    });
  });

  it("refuse le bureau du CEO", () => {
    expect(duplicate(source(), {}, { id: "ceo", kind: "ceo" })).toMatchObject({
      ok: false,
      error: { code: "ceo_office_no_hiring" },
    });
  });
});

describe("proposeAgentColor (#444)", () => {
  const wearing = (...colors: string[]) => colors.map((color) => ({ appearance: { color } }));

  it("propose la première couleur libre différente de celle de la source", () => {
    expect(proposeAgentColor(AGENT_COLORS[0]!, [])).toBe(AGENT_COLORS[1]);
    expect(proposeAgentColor("#000000", wearing(AGENT_COLORS[0]!.toUpperCase()))).toBe(
      AGENT_COLORS[1],
    );
  });

  it("compare sans casse avec la source", () => {
    expect(proposeAgentColor(AGENT_COLORS[0]!.toUpperCase(), [])).toBe(AGENT_COLORS[1]);
  });

  it("toutes les couleurs prises : reste différente de celle de la source", () => {
    const everyone = wearing(...AGENT_COLORS);
    expect(proposeAgentColor(AGENT_COLORS[0]!, everyone)).toBe(AGENT_COLORS[1]);
    expect(proposeAgentColor(AGENT_COLORS[1]!, everyone)).toBe(AGENT_COLORS[0]);
  });
});
