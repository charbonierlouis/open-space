import { describe, expect, it } from "vitest";
import { MAX_CONNECTOR_LEVELS, MAX_TOOL_ID_LENGTH } from "@open-space/shared/domain";
import { agentFixture } from "../../../testing/organisation-fixtures";
import { alwaysAllow, alwaysAllowTarget, setAgentConnectorLevels } from "./agent";
import { toolPolicyFor, toolPolicyForLevels } from "./tool-policy";

const restricted = () => agentFixture({ ...toolPolicyFor(["read", "edit", "web", "commands"]) });

describe("setAgentConnectorLevels (niveaux par connecteur, #207)", () => {
  it("pose les niveaux et date la modification, sans toucher aux outils", () => {
    const agent = restricted();
    const result = setAgentConnectorLevels(agent, { jira: "auto", docs: "never", wiki: "ask" }, 70);
    expect(result).toMatchObject({
      ok: true,
      value: {
        connectorLevels: { jira: "auto", docs: "never", wiki: "ask" },
        allowedTools: agent.allowedTools,
        requestableTools: agent.requestableTools,
        updatedAt: 70,
      },
    });
  });

  it("n'exige pas un agent restreint (les connecteurs ne dépendent pas des capacités)", () => {
    const result = setAgentConnectorLevels(agentFixture(), { jira: "auto" }, 70);
    expect(result).toMatchObject({ ok: true, value: { connectorLevels: { jira: "auto" } } });
  });

  it("remplace les niveaux précédents ; un objet vide les efface (retour au défaut)", () => {
    const agent = agentFixture({ connectorLevels: { jira: "auto" } });
    const replaced = setAgentConnectorLevels(agent, { docs: "ask" }, 70);
    expect(replaced.ok && replaced.value.connectorLevels).toEqual({ docs: "ask" });
    const cleared = setAgentConnectorLevels(agent, {}, 70);
    expect(cleared.ok && cleared.value).not.toHaveProperty("connectorLevels");
  });

  it("refuse le CEO (ceo_locked)", () => {
    expect(
      setAgentConnectorLevels(agentFixture({ kind: "ceo" }), { jira: "auto" }, 70),
    ).toMatchObject({ ok: false, error: { code: "ceo_locked" } });
  });

  it("refuse un niveau inconnu, un identifiant mal formé et un trop grand nombre de niveaux", () => {
    expect(setAgentConnectorLevels(agentFixture(), { jira: "always" }, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "connectorLevels.jira" },
    });
    expect(setAgentConnectorLevels(agentFixture(), { "Jira!": "auto" }, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "connectorLevels" },
    });
    const many = Object.fromEntries(
      Array.from({ length: MAX_CONNECTOR_LEVELS + 1 }, (_, index) => [`c${index}`, "ask"]),
    );
    expect(setAgentConnectorLevels(agentFixture(), many, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "connectorLevels" },
    });
  });
});

describe("alwaysAllow (« Toujours autoriser », #207)", () => {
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

  it("connecteur : le passe en « Automatique », même sur un agent non restreint, sans toucher aux autres", () => {
    const agent = agentFixture({ connectorLevels: { docs: "never" } });
    const result = alwaysAllow(agent, "mcp__atlassian__getJiraIssue", undefined, 70);
    expect(result).toMatchObject({
      ok: true,
      value: {
        grant: { kind: "connector", connectorId: "atlassian", level: "auto" },
        agent: { connectorLevels: { docs: "never", atlassian: "auto" }, updatedAt: 70 },
      },
    });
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

describe("setAgentConnectorLevels : longueur des identifiants (#207)", () => {
  it("refuse un identifiant plus long que MAX_TOOL_ID_LENGTH", () => {
    const tooLong = "a".repeat(MAX_TOOL_ID_LENGTH + 1);
    expect(setAgentConnectorLevels(agentFixture(), { [tooLong]: "auto" }, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "connectorLevels" },
    });
  });

  it("accepte un identifiant de MAX_TOOL_ID_LENGTH caractères", () => {
    const longest = "a".repeat(MAX_TOOL_ID_LENGTH);
    expect(setAgentConnectorLevels(agentFixture(), { [longest]: "auto" }, 70).ok).toBe(true);
  });
});

describe("alwaysAllowTarget : règle unique du cas d'usage et du bouton (#207)", () => {
  it("connecteur : proposé à tout agent, même non restreint", () => {
    expect(alwaysAllowTarget(agentFixture(), "mcp__atlassian__getJiraIssue", undefined)).toEqual({
      ok: true,
      value: { kind: "connector", connectorId: "atlassian", level: "auto" },
    });
  });

  it("connecteur réglé sur « Jamais » : refusé, comme une capacité « Jamais »", () => {
    const agent = agentFixture({ connectorLevels: { atlassian: "never" } });
    expect(alwaysAllowTarget(agent, "mcp__atlassian__getJiraIssue", undefined)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
    expect(alwaysAllow(agent, "mcp__atlassian__getJiraIssue", undefined, 70)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "tool" },
    });
  });

  it("connecteur déjà « Vous demande avant » ou « Automatique » : autorisé", () => {
    for (const level of ["ask", "auto"] as const) {
      const agent = agentFixture({ connectorLevels: { atlassian: level } });
      expect(alwaysAllowTarget(agent, "mcp__atlassian__x", undefined).ok).toBe(true);
    }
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
