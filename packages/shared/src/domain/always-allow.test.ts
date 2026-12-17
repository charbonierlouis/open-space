/**
 * « Toujours autoriser » pendant la session (#207, extension de la v21 ; skills #209, v22) : outils
 * de fonctionnement exécutés sans demande (sans `Skill`) et droit relevé à partir du nom d'outil et
 * de l'entrée d'une demande. Une seule écriture, appliquée à l'identique par le site (offre du
 * bouton, `alwaysAllow`) et par le bridge (`permission.response.alwaysAllow`).
 */
import { describe, expect, it } from "vitest";
import {
  CAPABILITY_TOOLS,
  OPERATING_TOOLS,
  SILENT_OPERATING_TOOLS,
  WORKSPACE_SKILLS_PLUGIN_NAME,
  alwaysAllowTargetOf,
  isForbiddenTool,
  isOperatingTool,
  isSilentOperatingTool,
} from "./index";

describe("outils de fonctionnement exécutés sans demande (#207)", () => {
  it("liste fermée : outils différés, liste de tâches, ressources MCP ; jamais Skill", () => {
    expect(SILENT_OPERATING_TOOLS).toEqual([
      "ToolSearch",
      "TodoWrite",
      "ListMcpResourcesTool",
      "ReadMcpResourceTool",
    ]);
  });

  it("sous-ensemble des outils de fonctionnement", () => {
    for (const tool of SILENT_OPERATING_TOOLS) expect(isOperatingTool(tool)).toBe(true);
    expect(OPERATING_TOOLS.filter((tool) => !isSilentOperatingTool(tool))).toEqual(["Skill"]);
  });

  it("Skill est demandé, mais reste un outil de fonctionnement jamais interdit", () => {
    expect(isSilentOperatingTool("Skill")).toBe(false);
    expect(isOperatingTool("Skill")).toBe(true);
    expect(
      isForbiddenTool("Skill", {
        allowedTools: [],
        requestableTools: [],
        toolApproval: "ask_always",
      }),
    ).toBe(false);
  });

  it("vrai pour les seuls outils de la liste, à la casse près", () => {
    for (const tool of SILENT_OPERATING_TOOLS) expect(isSilentOperatingTool(tool)).toBe(true);
    expect(isSilentOperatingTool("toolsearch")).toBe(false);
    expect(isSilentOperatingTool("Read")).toBe(false);
    expect(isSilentOperatingTool("mcp__atlassian__getJiraIssue")).toBe(false);
  });
});

describe("alwaysAllowTargetOf (#207, #209)", () => {
  it("outil de connecteur : le connecteur de son serveur MCP", () => {
    expect(alwaysAllowTargetOf("mcp__atlassian__getJiraIssue", {})).toEqual({
      kind: "connector",
      connectorId: "atlassian",
    });
    expect(alwaysAllowTargetOf("mcp__my-server__search", { query: "x" })).toEqual({
      kind: "connector",
      connectorId: "my-server",
    });
  });

  it("outil d'une capacité hors web : la capacité", () => {
    for (const capability of ["read", "edit", "commands"] as const) {
      for (const tool of CAPABILITY_TOOLS[capability]) {
        expect(alwaysAllowTargetOf(tool, {})).toEqual({ kind: "capability", capability });
      }
    }
  });

  it("capacité web : jamais relevée", () => {
    for (const tool of CAPABILITY_TOOLS.web) expect(alwaysAllowTargetOf(tool, {})).toBeUndefined();
  });

  it("outil rattaché à aucun droit réglable : rien", () => {
    for (const tool of [
      "Skill",
      "Agent",
      "ToolSearch",
      "read",
      "",
      "mcp__open_space_browser__navigate",
      "mcp__atlassian__",
      "mcp__Atlassian__getJiraIssue",
      "constructor",
      "__proto__",
    ]) {
      expect(alwaysAllowTargetOf(tool, {})).toBeUndefined();
    }
  });

  it("appel de Skill : la skill nommée par son entrée", () => {
    expect(alwaysAllowTargetOf("Skill", { skill: "jira-ticket-analysis" })).toEqual({
      kind: "skill",
      skill: "jira-ticket-analysis",
    });
    expect(
      alwaysAllowTargetOf("Skill", {
        skill: `${WORKSPACE_SKILLS_PLUGIN_NAME}:jira-ticket-analysis`,
      }),
    ).toEqual({ kind: "skill", skill: "jira-ticket-analysis" });
  });

  it("appel de Skill sans nom de skill valide, ou d'une skill d'un autre plugin : rien", () => {
    for (const input of [
      undefined,
      {},
      { skill: "" },
      { skill: "../jira" },
      { skill: "other-plugin:jira-ticket-analysis" },
    ]) {
      expect(alwaysAllowTargetOf("Skill", input)).toBeUndefined();
    }
  });

  it("l'entrée ne compte que pour Skill : un autre outil n'est jamais une skill", () => {
    expect(alwaysAllowTargetOf("Agent", { skill: "pdf" })).toBeUndefined();
    expect(alwaysAllowTargetOf("skill", { skill: "pdf" })).toBeUndefined();
    expect(alwaysAllowTargetOf("Read", { skill: "pdf" })).toEqual({
      kind: "capability",
      capability: "read",
    });
  });
});
