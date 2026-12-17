/**
 * Règle « outil interdit » du shared kernel (#69) : une seule écriture, appliquée à l'identique par
 * le bridge (refus définitif dans la garde) et par le site (refus automatique face à un bridge
 * ancien). Importé par l'index : tout le shared kernel est chargé (couverture des constantes).
 */
import { describe, expect, it } from "vitest";
import {
  AUTO_EXECUTED_PATHS,
  CAPABILITY_TOOLS,
  CONNECTOR_LEVELS,
  CONNECTOR_NEVER_MESSAGE,
  FORBIDDEN_TOOL_MESSAGE,
  MAX_CONNECTOR_LEVELS,
  MAX_COMPANY_TOOLS,
  MAX_TOOL_ID_LENGTH,
  MCP_TOOL_PREFIX,
  OPERATING_TOOLS,
  READ_ONLY_TOOLS,
  autoApprovedTools,
  connectorIdOfTool,
  isAutoExecutedPath,
  isAutoExecutedSegment,
  connectorLevelOf,
  effectiveConnectorLevel,
  forbiddenToolDenial,
  isConnectorLevel,
  isForbiddenTool,
  isForbiddenToolDenial,
  isOperatingTool,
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

describe("niveau d'un connecteur (#207)", () => {
  it("trois niveaux, dans l'ordre d'affichage : Jamais, Demander, Automatique", () => {
    expect(CONNECTOR_LEVELS).toEqual(["never", "ask", "auto"]);
  });

  it("isConnectorLevel ne reconnaît que les trois niveaux", () => {
    for (const level of CONNECTOR_LEVELS) expect(isConnectorLevel(level)).toBe(true);
    for (const value of ["", "Auto", "always", "default", 1, null, undefined, {}]) {
      expect(isConnectorLevel(value)).toBe(false);
    }
  });

  it("au plus autant de niveaux que d'outils d'une entreprise", () => {
    expect(MAX_CONNECTOR_LEVELS).toBe(MAX_COMPANY_TOOLS);
  });

  it("niveau réglé : appliqué tel quel, annoté lecture seule ou non", () => {
    expect(effectiveConnectorLevel("auto", false)).toBe("auto");
    expect(effectiveConnectorLevel("ask", true)).toBe("ask");
    expect(effectiveConnectorLevel("never", true)).toBe("never");
  });

  it("sans réglage : automatique si l'outil est annoté lecture seule, sinon demandé", () => {
    expect(effectiveConnectorLevel(undefined, true)).toBe("auto");
    expect(effectiveConnectorLevel(undefined, false)).toBe("ask");
  });

  it("connectorLevelOf : propriétés propres et niveaux connus seulement", () => {
    const levels = { atlassian: "auto", github: "never" } as const;
    expect(connectorLevelOf(levels, "atlassian")).toBe("auto");
    expect(connectorLevelOf(levels, "github")).toBe("never");
    expect(connectorLevelOf(levels, "notion")).toBeUndefined();
    expect(connectorLevelOf(undefined, "atlassian")).toBeUndefined();
    // Une clé héritée du prototype (`constructor` est un identifiant d'outil valide) n'est pas un réglage.
    expect(connectorLevelOf(levels, "constructor")).toBeUndefined();
    expect(connectorLevelOf(JSON.parse('{"x":"maybe"}') as never, "x")).toBeUndefined();
  });

  it("le message de refus « Jamais » est une constante sans gabarit", () => {
    expect(CONNECTOR_NEVER_MESSAGE.length).toBeGreaterThan(0);
    expect(CONNECTOR_NEVER_MESSAGE).not.toMatch(/[{}$]/);
    expect(CONNECTOR_NEVER_MESSAGE).not.toBe(FORBIDDEN_TOOL_MESSAGE);
  });
});

describe("connectorIdOfTool (#207)", () => {
  it("rend l'identifiant du serveur d'un outil `mcp__<id>__<outil>`", () => {
    expect(connectorIdOfTool("mcp__atlassian__getJiraIssue")).toBe("atlassian");
    expect(connectorIdOfTool("mcp__atlassian__getAccessibleAtlassianResources")).toBe("atlassian");
    expect(connectorIdOfTool("mcp__my-server__search_all")).toBe("my-server");
    expect(connectorIdOfTool("mcp__github__a__b")).toBe("github");
  });

  it("rien pour un outil intégré, un nom incomplet ou un serveur hors TOOL_ID_PATTERN", () => {
    expect(connectorIdOfTool("Read")).toBeUndefined();
    expect(connectorIdOfTool("ToolSearch")).toBeUndefined();
    expect(connectorIdOfTool("mcp__atlassian")).toBeUndefined();
    expect(connectorIdOfTool("mcp__atlassian__")).toBeUndefined();
    expect(connectorIdOfTool("mcp____getJiraIssue")).toBeUndefined();
    expect(connectorIdOfTool("mcp__Atlassian__getJiraIssue")).toBeUndefined();
    expect(connectorIdOfTool("mcp__open_space_browser__navigate")).toBeUndefined();
    expect(connectorIdOfTool(`mcp__${"a".repeat(MAX_TOOL_ID_LENGTH + 1)}__x`)).toBeUndefined();
    expect(connectorIdOfTool(`mcp__${"a".repeat(MAX_TOOL_ID_LENGTH)}__x`)).toBe(
      "a".repeat(MAX_TOOL_ID_LENGTH),
    );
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
