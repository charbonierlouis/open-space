import { describe, expect, it } from "vitest";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { alwaysAllow, alwaysAllowTarget } from "./agent";
import { toolPolicyFor, toolPolicyForLevels } from "./tool-policy";

const restricted = () => agentFixture({ ...toolPolicyFor(["read", "edit", "web", "commands"]) });

describe("alwaysAllow (« Toujours autoriser », #207, #290)", () => {
  it("capacité : passe de « Demander » à « Automatique » et le dit", () => {
    const agent = agentFixture({
      ...toolPolicyForLevels({ read: "auto", edit: "ask", web: "never", commands: "ask" }),
    });
    const result = alwaysAllow(agent, "Bash", undefined, 70);
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "capability", capability: "commands", level: "auto" } },
    });
    if (!result.ok) return;
    expect(result.value.agent.allowedTools).toContain("Bash");
    expect(result.value.agent.requestableTools).toContain("Edit");
    expect(result.value.agent.requestableTools).not.toContain("Bash");
    expect(result.value.agent.updatedAt).toBe(70);
  });

  it("capacité déjà automatique : sans effet, droit rendu quand même", () => {
    const agent = agentFixture({
      ...toolPolicyForLevels({ read: "auto", edit: "auto", web: "never", commands: "ask" }),
    });
    const result = alwaysAllow(agent, "Write", undefined, 70);
    expect(result).toMatchObject({ ok: true, value: { grant: { capability: "edit" } } });
  });

  it("refuse le web : il ne peut jamais être automatique (invalid, champ tool)", () => {
    expect(alwaysAllow(restricted(), "WebFetch", undefined, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
  });

  it("refuse une capacité réglée sur « Jamais » (pas d'élévation sans demande)", () => {
    const agent = agentFixture({
      ...toolPolicyForLevels({ read: "auto", edit: "never", web: "never", commands: "ask" }),
    });
    expect(alwaysAllow(agent, "Edit", undefined, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
  });

  it("refuse une capacité sur un agent non restreint (agent_not_restricted)", () => {
    expect(alwaysAllow(agentFixture(), "Bash", undefined, 70)).toMatchObject({
      ok: false,
      error: { code: "agent_not_restricted" },
    });
  });

  it("connecteur : vaut pour la tâche seulement, même sur un agent non restreint : la fiche ne change pas (#290)", () => {
    const agent = agentFixture();
    const result = alwaysAllow(agent, "mcp__atlassian__getJiraIssue", undefined, 70);
    expect(result).toEqual({
      ok: true,
      value: { grant: { kind: "connector", server: "atlassian", level: "auto" }, agent },
    });
    expect(result.ok && result.value.agent).toBe(agent);
    expect(result.ok && result.value.agent).not.toHaveProperty("connectorLevels");
  });

  it("connecteur claude.ai : le nom du serveur est celui que Claude Code écrit dans le nom d'outil", () => {
    const result = alwaysAllow(agentFixture(), "mcp__claude_ai_Figma__get_design", undefined, 70);
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "connector", server: "claude_ai_Figma" } },
    });
  });

  it("serveur interne d'Open Space (navigateur, organisation, livrables) : aucun droit à relever", () => {
    for (const tool of [
      "mcp__open_space_browser__navigate",
      "mcp__open_space_organisation__list",
      "mcp__open_space__verdict",
    ]) {
      expect(alwaysAllow(agentFixture(), tool, undefined, 70)).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "tool" },
      });
    }
  });

  it("refuse le CEO (ceo_locked), pour une capacité comme pour un connecteur", () => {
    const ceo = agentFixture({ kind: "ceo" });
    for (const tool of ["Bash", "mcp__atlassian__getJiraIssue"]) {
      expect(alwaysAllow(ceo, tool, undefined, 70)).toMatchObject({
        ok: false,
        error: { code: "ceo_locked" },
      });
    }
  });

  it("refuse un outil rattachable à aucun droit (invalid, champ tool)", () => {
    for (const tool of ["Agent", "ToolSearch", "mcp__", "mcp__seul", "n'importe quoi"]) {
      expect(alwaysAllow(restricted(), tool, undefined, 70)).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "tool" },
      });
    }
  });
});

describe("alwaysAllowTarget : règle unique du cas d'usage et du bouton (#207)", () => {
  it("connecteur : proposé à tout agent, même non restreint (pour la tâche seulement)", () => {
    expect(alwaysAllowTarget(agentFixture(), "mcp__atlassian__getJiraIssue", undefined)).toEqual({
      ok: true,
      value: { kind: "connector", server: "atlassian", level: "auto" },
    });
  });

  it("capacité : la capacité de l'outil, pour un agent restreint", () => {
    expect(alwaysAllowTarget(restricted(), "Bash", undefined)).toEqual({
      ok: true,
      value: { kind: "capability", capability: "commands", level: "auto" },
    });
  });

  it("refuse le web, une capacité « Jamais », un agent non restreint, le CEO, un outil sans droit", () => {
    expect(alwaysAllowTarget(restricted(), "WebFetch", undefined).ok).toBe(false);
    const never = agentFixture({
      ...toolPolicyForLevels({ read: "auto", edit: "ask", web: "never", commands: "never" }),
    });
    expect(alwaysAllowTarget(never, "Bash", undefined).ok).toBe(false);
    expect(alwaysAllowTarget(agentFixture(), "Bash", undefined)).toMatchObject({
      ok: false,
      error: { code: "agent_not_restricted" },
    });
    expect(alwaysAllowTarget(agentFixture({ kind: "ceo" }), "Bash", undefined)).toMatchObject({
      ok: false,
      error: { code: "ceo_locked" },
    });
    expect(alwaysAllowTarget(restricted(), "ToolSearch", undefined).ok).toBe(false);
  });
});
