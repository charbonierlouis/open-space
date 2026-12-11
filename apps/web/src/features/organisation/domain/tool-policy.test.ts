import { CAPABILITY_TOOLS, READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  checkCapabilities,
  forbiddenCapabilities,
  isToolForbiddenForAgent,
  toolPolicyFor,
} from "./tool-policy";

describe("toolPolicyFor : outils dérivés des capacités cochées (#69)", () => {
  it("lecture seule : outils de lecture auto-approuvés, rien à demander", () => {
    expect(toolPolicyFor(["read"])).toEqual({
      allowedTools: [...READ_ONLY_TOOLS],
      requestableTools: [],
      toolApproval: "auto_read_only",
    });
  });

  it("modifier, web, commandes : les outils de la règle partagée, à demander", () => {
    const policy = toolPolicyFor(["read", "edit", "web", "commands"]);
    expect(policy.allowedTools).toEqual([...READ_ONLY_TOOLS]);
    expect(policy.requestableTools).toEqual([
      ...CAPABILITY_TOOLS.edit,
      ...CAPABILITY_TOOLS.web,
      ...CAPABILITY_TOOLS.commands,
    ]);
    expect(policy.toolApproval).toBe("ask_always");
  });

  it("une capacité décochée n'ajoute aucun de ses outils", () => {
    const { requestableTools } = toolPolicyFor(["read", "commands"]);
    for (const tool of [...CAPABILITY_TOOLS.edit, ...CAPABILITY_TOOLS.web]) {
      expect(requestableTools).not.toContain(tool);
    }
    expect(requestableTools).toEqual([...CAPABILITY_TOOLS.commands]);
  });

  it("sans lecture : rien n'est auto-approuvé et la lecture n'est pas permise", () => {
    expect(toolPolicyFor(["commands"])).toEqual({
      allowedTools: [],
      requestableTools: [...CAPABILITY_TOOLS.commands],
      toolApproval: "ask_always",
    });
  });
});

describe("forbiddenCapabilities : ce qui s'affiche « Jamais »", () => {
  it("liste, dans l'ordre d'affichage, les capacités non cochées", () => {
    expect(forbiddenCapabilities(["read"])).toEqual(["edit", "web", "commands"]);
    expect(forbiddenCapabilities(["commands", "read"])).toEqual(["edit", "web"]);
    expect(forbiddenCapabilities(["read", "edit", "web", "commands"])).toEqual([]);
  });
});

describe("isToolForbiddenForAgent : outil interdit à un agent, règle du shared kernel (#69)", () => {
  const reader = {
    id: "a1",
    allowedTools: [...READ_ONLY_TOOLS],
    requestableTools: [] as string[],
    toolApproval: "auto_read_only" as const,
  };
  const developer = {
    ...reader,
    id: "a2",
    requestableTools: ["Edit", "Bash"],
    toolApproval: "ask_always" as const,
  };
  const legacy = { id: "a3", allowedTools: ["Read"], toolApproval: "ask_always" as const };
  const roster = { o1: [reader], o2: [developer, legacy] };

  it("un outil hors des outils permis est interdit, dans n'importe quel bureau", () => {
    expect(isToolForbiddenForAgent(roster, "a1", "Bash")).toBe(true);
    expect(isToolForbiddenForAgent(roster, "a2", "WebFetch")).toBe(true);
  });

  it("un outil permis ne l'est pas", () => {
    expect(isToolForbiddenForAgent(roster, "a1", "Read")).toBe(false);
    expect(isToolForbiddenForAgent(roster, "a2", "Bash")).toBe(false);
  });

  it.each(["ToolSearch", "TodoWrite", "Skill", "ListMcpResourcesTool", "ReadMcpResourceTool"])(
    "l'outil de fonctionnement %s n'est jamais interdit : la demande est montrée normalement",
    (tool) => {
      expect(isToolForbiddenForAgent(roster, "a1", tool)).toBe(false);
    },
  );

  it("un outil MCP n'est jamais interdit", () => {
    expect(isToolForbiddenForAgent(roster, "a1", "mcp__github__search")).toBe(false);
  });

  it("agent inconnu ou sans liste (créé avant #69) : rien n'est interdit", () => {
    expect(isToolForbiddenForAgent(roster, "a3", "Bash")).toBe(false);
    expect(isToolForbiddenForAgent(roster, "inconnu", "Bash")).toBe(false);
  });
});

describe("checkCapabilities : validation unique, embauche et restriction (#185)", () => {
  it("accepte des capacités connues, rendues dans l'ordre d'affichage", () => {
    expect(checkCapabilities(["commands", "read"])).toEqual({
      ok: true,
      value: ["read", "commands"],
    });
  });

  it("refuse une liste vide : au moins une capacité", () => {
    expect(checkCapabilities([])).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "capabilities" },
    });
  });

  it("refuse une capacité inconnue et un doublon, en citant les identifiants de l'API", () => {
    for (const bad of [
      ["read", "teleport"],
      ["web", "web"],
    ]) {
      const result = checkCapabilities(bad);
      expect(result).toMatchObject({ ok: false, error: { field: "capabilities" } });
      expect(!result.ok && result.error.message).toMatch(/read, edit, web, commands/);
    }
  });
});
