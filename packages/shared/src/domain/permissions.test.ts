/**
 * Règle « outil interdit » du shared kernel (#69) : une seule écriture, appliquée à l'identique par
 * le bridge (refus définitif dans la garde) et par le site (refus automatique face à un bridge
 * ancien). Importé par l'index : tout le shared kernel est chargé (couverture des constantes).
 */
import { describe, expect, it } from "vitest";
import {
  AUTO_EXECUTED_PATHS,
  BROWSER_MCP_SERVER_NAME,
  CAPABILITY_TOOLS,
  DELIVERABLE_MCP_SERVER_NAME,
  FORBIDDEN_TOOL_MESSAGE,
  INTERNAL_MCP_SERVER_PREFIX,
  MAX_CLAUDE_CONNECTOR_NAME_LENGTH,
  MCP_TOOL_PREFIX,
  OPERATING_TOOLS,
  ORGANISATION_MCP_SERVER_NAME,
  READ_ONLY_TOOLS,
  autoApprovedTools,
  isAutoExecutedPath,
  isAutoExecutedSegment,
  forbiddenToolDenial,
  isForbiddenTool,
  isForbiddenToolDenial,
  isInternalMcpServerName,
  isOperatingTool,
  mcpServerOfTool,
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

describe("isOperatingTool (#207)", () => {
  it("vrai pour chaque outil de fonctionnement, et pour eux seuls", () => {
    for (const tool of OPERATING_TOOLS) expect(isOperatingTool(tool)).toBe(true);
    expect(isOperatingTool("Read")).toBe(false);
    expect(isOperatingTool("toolsearch")).toBe(false);
    expect(isOperatingTool("mcp__atlassian__getJiraIssue")).toBe(false);
  });
});

describe("mcpServerOfTool (#290)", () => {
  it("rend le serveur MCP d'un outil `mcp__<serveur>__<outil>`, tel qu'écrit dans le nom", () => {
    expect(mcpServerOfTool("mcp__atlassian__getJiraIssue")).toBe("atlassian");
    expect(mcpServerOfTool("mcp__my-server__search_all")).toBe("my-server");
    expect(mcpServerOfTool("mcp__github__a__b")).toBe("github");
    // Connecteur claude.ai : nom normalisé par Claude Code (`claude.ai Figma`).
    expect(mcpServerOfTool("mcp__claude_ai_Figma__get_design_context")).toBe("claude_ai_Figma");
    // Règle syntaxique : un serveur interne est aussi rendu, l'appelant décide.
    expect(mcpServerOfTool("mcp__open_space_browser__navigate")).toBe("open_space_browser");
  });

  it("rien pour un outil intégré, un nom incomplet ou un serveur hors motif ou trop long", () => {
    expect(mcpServerOfTool("Read")).toBeUndefined();
    expect(mcpServerOfTool("ToolSearch")).toBeUndefined();
    expect(mcpServerOfTool("mcp__atlassian")).toBeUndefined();
    expect(mcpServerOfTool("mcp__atlassian__")).toBeUndefined();
    expect(mcpServerOfTool("mcp____getJiraIssue")).toBeUndefined();
    expect(mcpServerOfTool("mcp__claude.ai Figma__x")).toBeUndefined();
    const longest = "a".repeat(MAX_CLAUDE_CONNECTOR_NAME_LENGTH);
    expect(mcpServerOfTool(`mcp__${longest}a__x`)).toBeUndefined();
    expect(mcpServerOfTool(`mcp__${longest}__x`)).toBe(longest);
  });
});

describe("serveurs MCP internes d'Open Space (#290)", () => {
  it("préfixe réservé, porté par tous les serveurs internes des sessions d'agents", () => {
    expect(INTERNAL_MCP_SERVER_PREFIX).toBe("open_space");
    for (const name of [
      "open_space",
      BROWSER_MCP_SERVER_NAME,
      ORGANISATION_MCP_SERVER_NAME,
      DELIVERABLE_MCP_SERVER_NAME,
    ]) {
      expect(isInternalMcpServerName(name)).toBe(true);
    }
  });

  it("un connecteur Claude Code n'est pas interne, même s'il commence pareil sans séparateur", () => {
    for (const name of ["figma", "claude_ai_Figma", "open_spaces", "open-space", "Open_space"]) {
      expect(isInternalMcpServerName(name)).toBe(false);
    }
  });
});

describe("fichiers auto-exécutés (#207)", () => {
  it("liste les fichiers et dossiers qui s'exécutent tout seuls chez l'utilisateur", () => {
    expect(AUTO_EXECUTED_PATHS).toEqual([
      ".envrc",
      ".vscode",
      ".idea",
      ".husky",
      ".devcontainer",
      ".claude",
    ]);
  });

  it("isAutoExecutedSegment : un segment exact seulement", () => {
    expect(isAutoExecutedSegment(".vscode")).toBe(true);
    expect(isAutoExecutedSegment("vscode")).toBe(false);
    expect(isAutoExecutedSegment(".vscode2")).toBe(false);
  });

  it("isAutoExecutedPath : à toute profondeur, séparateurs / et \\", () => {
    expect(isAutoExecutedPath(".vscode/tasks.json")).toBe(true);
    expect(isAutoExecutedPath("/home/u/p/.envrc")).toBe(true);
    expect(isAutoExecutedPath("C:\\p\\.husky\\pre-commit")).toBe(true);
    expect(isAutoExecutedPath("src/vscode.ts")).toBe(false);
    expect(isAutoExecutedPath("")).toBe(false);
  });

  it("`.claude` (skills, réglages, hooks) : toute écriture dessous est toujours demandée (#209)", () => {
    expect(isAutoExecutedSegment(".claude")).toBe(true);
    expect(isAutoExecutedPath(".claude/skills/deploy/SKILL.md")).toBe(true);
    expect(isAutoExecutedPath("/ws/projet/.claude/settings.json")).toBe(true);
    expect(isAutoExecutedPath("claude/skills/x.md")).toBe(false);
    expect(isAutoExecutedPath("src/.claudette/x.md")).toBe(false);
  });
});
