/**
 * Règle « outil interdit » du shared kernel (#69) : une seule écriture, appliquée à l'identique par
 * le bridge (refus définitif dans la garde) et par le site (refus automatique face à un bridge
 * ancien). Importé par l'index : tout le shared kernel est chargé (couverture des constantes).
 */
import { describe, expect, it } from "vitest";
import {
  CAPABILITY_TOOLS,
  FORBIDDEN_TOOL_MESSAGE,
  MCP_TOOL_PREFIX,
  OPERATING_TOOLS,
  READ_ONLY_TOOLS,
  autoApprovedTools,
  forbiddenToolDenial,
  isForbiddenTool,
  isForbiddenToolDenial,
  operatingTools,
  permittedTools,
  type ToolPermissions,
} from "./index";

const reviewer: ToolPermissions = {
  allowedTools: [...READ_ONLY_TOOLS],
  requestableTools: ["Bash"],
  toolApproval: "ask_always",
};

describe("outils de fonctionnement", () => {
  it("aucun n'appartient à une capacité (sinon il serait à la fois exempté et lié à une case)", () => {
    const capabilityTools: readonly string[] = Object.values(CAPABILITY_TOOLS).flat();
    expect(OPERATING_TOOLS.filter((tool) => capabilityTools.includes(tool))).toEqual([]);
  });

  it("liste fermée : chargement des outils différés, liste de tâches, ressources MCP, skills", () => {
    expect(OPERATING_TOOLS).toEqual([
      "ToolSearch",
      "TodoWrite",
      "ListMcpResourcesTool",
      "ReadMcpResourceTool",
      "Skill",
    ]);
  });

  it("sans connecteur ni plugin : seulement ToolSearch et TodoWrite", () => {
    expect(operatingTools({ connector: false, plugin: false })).toEqual([
      "ToolSearch",
      "TodoWrite",
    ]);
  });

  it("un connecteur ajoute les ressources MCP, un plugin ajoute Skill", () => {
    expect(operatingTools({ connector: true, plugin: false })).toEqual([
      "ToolSearch",
      "TodoWrite",
      "ListMcpResourcesTool",
      "ReadMcpResourceTool",
    ]);
    expect(operatingTools({ connector: false, plugin: true })).toEqual([
      "ToolSearch",
      "TodoWrite",
      "Skill",
    ]);
  });
});

describe("outils auto-approuvés et permis", () => {
  it("auto-approuvés : allowedTools, plus la lecture seule en auto_read_only, sans doublon", () => {
    expect(autoApprovedTools(["Read", "Bash"], "ask_always")).toEqual(["Read", "Bash"]);
    expect(autoApprovedTools(["Read"], "auto_read_only")).toEqual([...READ_ONLY_TOOLS]);
  });

  it("permis : auto-approuvés ∪ demandables, sans doublon", () => {
    expect(permittedTools(["Read"], ["Edit", "Read"], "ask_always")).toEqual(["Read", "Edit"]);
    expect(permittedTools([], ["Bash"], "auto_read_only")).toEqual([...READ_ONLY_TOOLS, "Bash"]);
  });
});

describe("isForbiddenTool", () => {
  it("sans requestableTools (agent d'avant la v18) : rien n'est interdit", () => {
    expect(isForbiddenTool("Bash", { allowedTools: [], toolApproval: "ask_always" })).toBe(false);
    expect(
      isForbiddenTool("Bash", {
        allowedTools: [],
        requestableTools: undefined,
        toolApproval: "ask_always",
      }),
    ).toBe(false);
  });

  it("un outil intégré hors des outils permis est interdit", () => {
    expect(isForbiddenTool("Edit", reviewer)).toBe(true);
    expect(isForbiddenTool("WebFetch", reviewer)).toBe(true);
    expect(isForbiddenTool("Agent", reviewer)).toBe(true);
  });

  it("auto-approuvés et demandables sont permis", () => {
    expect(isForbiddenTool("Read", reviewer)).toBe(false);
    expect(isForbiddenTool("Bash", reviewer)).toBe(false);
  });

  it("la lecture seule est permise en auto_read_only, pas en ask_always sans allowedTools", () => {
    const reader: ToolPermissions = {
      allowedTools: [],
      requestableTools: [],
      toolApproval: "auto_read_only",
    };
    expect(isForbiddenTool("Grep", reader)).toBe(false);
    expect(isForbiddenTool("Grep", { ...reader, toolApproval: "ask_always" })).toBe(true);
  });

  it("les outils de fonctionnement ne sont jamais interdits, même avec une liste vide", () => {
    const locked: ToolPermissions = {
      allowedTools: [],
      requestableTools: [],
      toolApproval: "ask_always",
    };
    for (const tool of OPERATING_TOOLS) expect(isForbiddenTool(tool, locked)).toBe(false);
  });

  it("les outils MCP (connecteurs, navigateur, outils internes) ne sont jamais interdits", () => {
    const locked: ToolPermissions = {
      allowedTools: [],
      requestableTools: [],
      toolApproval: "ask_always",
    };
    expect(MCP_TOOL_PREFIX).toBe("mcp__");
    expect(isForbiddenTool("mcp__github__create_issue", locked)).toBe(false);
    expect(isForbiddenTool("mcp__open-space__report_verdict", locked)).toBe(false);
  });
});

describe("refus d'un outil interdit", () => {
  it("porte le message commun et un discriminant `cause`", () => {
    expect(forbiddenToolDenial()).toEqual({
      decision: "deny",
      cause: "forbidden",
      reason: FORBIDDEN_TOOL_MESSAGE,
    });
  });

  it("se reconnaît par son discriminant, jamais par le texte", () => {
    expect(isForbiddenToolDenial(forbiddenToolDenial())).toBe(true);
    expect(isForbiddenToolDenial({ decision: "deny", reason: FORBIDDEN_TOOL_MESSAGE })).toBe(false);
    expect(isForbiddenToolDenial({ decision: "ask" })).toBe(false);
  });
});
