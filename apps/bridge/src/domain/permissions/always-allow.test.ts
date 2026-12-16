import { describe, expect, it } from "vitest";
import { alwaysAllowRaise } from "./always-allow";

const base = {
  connectorIds: ["atlassian", "slack"],
  allowedTools: ["Read"],
  toolApproval: "ask_always" as const,
};

describe("alwaysAllowRaise : droit relevé par « Toujours autoriser » (#207)", () => {
  it("connecteur relié : relève le connecteur", () => {
    expect(alwaysAllowRaise({ ...base, tool: "mcp__atlassian__getJiraIssue" })).toEqual({
      kind: "connector",
      connectorId: "atlassian",
    });
  });

  it("connecteur sur « ask » ou sans réglage : relevé", () => {
    for (const connectorLevels of [{ atlassian: "ask" as const }, {}]) {
      expect(
        alwaysAllowRaise({ ...base, connectorLevels, tool: "mcp__atlassian__getJiraIssue" }),
      ).toEqual({ kind: "connector", connectorId: "atlassian" });
    }
  });

  it("connecteur sur « never » : ignoré", () => {
    expect(
      alwaysAllowRaise({
        ...base,
        connectorLevels: { atlassian: "never" },
        tool: "mcp__atlassian__getJiraIssue",
      }),
    ).toBeUndefined();
  });

  it("serveur non relié, interne ou plugin : ignoré", () => {
    for (const tool of ["mcp__pirate__x", "mcp__open_space__verdict"]) {
      expect(alwaysAllowRaise({ ...base, tool })).toBeUndefined();
    }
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
