import { CAPABILITY_TOOLS, READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { forbiddenCapabilities, isForbiddenTool, toolPolicyFor } from "./tool-policy";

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

describe("isForbiddenTool : outil interdit à un agent (défense en profondeur)", () => {
  const reader = {
    allowedTools: [...READ_ONLY_TOOLS],
    requestableTools: [] as string[],
    toolApproval: "auto_read_only" as const,
  };
  const developer = {
    ...reader,
    requestableTools: ["Edit", "Bash"],
    toolApproval: "ask_always" as const,
  };

  it("un outil hors des outils permis est interdit", () => {
    expect(isForbiddenTool(reader, "Bash")).toBe(true);
    expect(isForbiddenTool(reader, "Write")).toBe(true);
    expect(isForbiddenTool(developer, "WebFetch")).toBe(true);
  });

  it("un outil auto-approuvé, demandable ou de lecture seule en auto_read_only est permis", () => {
    expect(isForbiddenTool(reader, "Read")).toBe(false);
    expect(isForbiddenTool(developer, "Edit")).toBe(false);
    expect(isForbiddenTool(developer, "Bash")).toBe(false);
    expect(
      isForbiddenTool({ ...reader, allowedTools: [], toolApproval: "auto_read_only" }, "Grep"),
    ).toBe(false);
  });

  it("sans lecture auto-approuvée (ask_always), la lecture hors liste est interdite", () => {
    expect(
      isForbiddenTool(
        { allowedTools: [], requestableTools: ["Bash"], toolApproval: "ask_always" },
        "Read",
      ),
    ).toBe(true);
  });

  it("les outils MCP ne sont jamais concernés (filtrés par task.assign.tools)", () => {
    expect(isForbiddenTool(reader, "mcp__github__search")).toBe(false);
  });

  it("un agent sans liste (créé avant #69) garde l'ancien comportement : rien n'est interdit", () => {
    expect(isForbiddenTool({ allowedTools: ["Read"], toolApproval: "ask_always" }, "Bash")).toBe(
      false,
    );
  });
});
