import { describe, expect, it } from "vitest";
import { alwaysAllowRaise } from "./always-allow";

const base = {
  connectorServers: ["figma", "claude_ai_Figma"],
  allowedTools: ["Read"],
  toolApproval: "ask_always" as const,
};

describe("alwaysAllowRaise : droit relevé par « Toujours autoriser » (#207, #290)", () => {
  it("connecteur chargé : ouvre le serveur pour la session (nom normalisé par Claude Code)", () => {
    expect(alwaysAllowRaise({ ...base, tool: "mcp__figma__get_file" })).toEqual({
      kind: "connector",
      server: "figma",
    });
    expect(alwaysAllowRaise({ ...base, tool: "mcp__claude_ai_Figma__whoami" })).toEqual({
      kind: "connector",
      server: "claude_ai_Figma",
    });
  });

  it("serveur non chargé comme connecteur (plugin, projet, inconnu) ou interne : ignoré", () => {
    for (const tool of [
      "mcp__pirate__x",
      "mcp__open_space__verdict",
      "mcp__open_space_browser__go",
    ]) {
      expect(alwaysAllowRaise({ ...base, tool })).toBeUndefined();
    }
  });

  it("serveur refusé même s'il figurait dans les connecteurs : ignoré", () => {
    expect(
      alwaysAllowRaise({ ...base, refusedServers: ["figma"], tool: "mcp__figma__x" }),
    ).toBeUndefined();
  });

  it("capacité : tous les outils de la capacité sont relevés", () => {
    expect(alwaysAllowRaise({ ...base, tool: "Bash" })).toEqual({
      kind: "tools",
      tools: ["Bash", "PowerShell", "Monitor", "TaskStop", "BashOutput", "KillShell"],
    });
  });

  it("jamais un outil interdit : seuls les outils permis sont relevés", () => {
    const raise = alwaysAllowRaise({
      ...base,
      requestableTools: ["Bash", "Monitor"],
      tool: "Bash",
    });
    expect(raise).toEqual({ kind: "tools", tools: ["Bash", "Monitor"] });
  });

  it("outil lui-même interdit : ignoré", () => {
    expect(
      alwaysAllowRaise({ ...base, requestableTools: [], allowedTools: [], tool: "Bash" }),
    ).toBeUndefined();
  });

  it("web, Skill, outil inconnu : ignoré", () => {
    for (const tool of ["WebFetch", "WebSearch", "Skill", "Inconnu"]) {
      expect(alwaysAllowRaise({ ...base, tool })).toBeUndefined();
    }
  });

  it("écriture d'un fichier auto-exécuté : ignoré", () => {
    expect(
      alwaysAllowRaise({ ...base, tool: "Write", writesAutoExecutedFile: true }),
    ).toBeUndefined();
  });
});
