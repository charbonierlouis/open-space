import { CONNECTOR_NEVER_MESSAGE } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const readOnly: ToolGuardFacts = { ...safe, annotatedReadOnly: true };

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  connectorIds: ["atlassian", "slack"],
  ...over,
});

describe("decideToolUse : outils de fonctionnement (#207)", () => {
  for (const tool of ["ToolSearch", "TodoWrite", "ListMcpResourcesTool", "ReadMcpResourceTool"]) {
    it(`${tool} est toujours exécuté sans demande, quels que soient les réglages`, () => {
      expect(decideToolUse(policy(), tool, safe)).toEqual({ decision: "none" });
      expect(decideToolUse(policy({ requestableTools: [] }), tool, safe)).toEqual({
        decision: "none",
      });
      expect(decideToolUse({ allowedTools: [], toolApproval: "ask_always" }, tool, safe)).toEqual({
        decision: "none",
      });
    });
  }

  it("Skill reste permis mais chaque appel est demandé, quels que soient les réglages", () => {
    expect(decideToolUse(policy(), "Skill", safe)).toEqual({ decision: "ask" });
    expect(decideToolUse(policy({ allowedTools: ["Skill"] }), "Skill", safe)).toEqual({
      decision: "ask",
    });
    expect(decideToolUse(policy({ requestableTools: [] }), "Skill", safe)).toEqual({
      decision: "ask",
    });
  });

  it("le confinement reste prioritaire", () => {
    const denial = { decision: "deny" as const, reason: "hors dossier" };
    expect(decideToolUse(policy(), "ToolSearch", { ...safe, confinementDenial: denial })).toBe(
      denial,
    );
  });

  it("ReadMcpResourceTool est refusé si le serveur visé est un connecteur sur « Jamais »", () => {
    const p = policy({ connectorLevels: { atlassian: "never" } });
    expect(
      decideToolUse(p, "ReadMcpResourceTool", safe, { server: "atlassian", uri: "x" }),
    ).toEqual({ decision: "deny", reason: CONNECTOR_NEVER_MESSAGE });
    expect(decideToolUse(p, "ReadMcpResourceTool", safe, { server: "slack", uri: "x" })).toEqual({
      decision: "none",
    });
    expect(decideToolUse(p, "ReadMcpResourceTool", safe, "pas un objet")).toEqual({
      decision: "none",
    });
  });
});

describe("decideToolUse : niveau par connecteur (#207)", () => {
  it("auto : sans demande, même non annoté, même en ask_always (Web = Demander)", () => {
    const p = policy({ connectorLevels: { atlassian: "auto" } });
    expect(decideToolUse(p, "mcp__atlassian__getJiraIssue", safe)).toEqual({ decision: "none" });
  });

  it("never : refus définitif avec la raison, même annoté ou dans allowedTools", () => {
    const p = policy({
      connectorLevels: { atlassian: "never" },
      allowedTools: ["mcp__atlassian__getJiraIssue"],
    });
    expect(decideToolUse(p, "mcp__atlassian__getJiraIssue", readOnly)).toEqual({
      decision: "deny",
      reason: CONNECTOR_NEVER_MESSAGE,
    });
  });

  it("ask : toujours demandé, même annoté lecture seule, même en auto_read_only", () => {
    const p = policy({ connectorLevels: { atlassian: "ask" }, toolApproval: "auto_read_only" });
    expect(decideToolUse(p, "mcp__atlassian__getJiraIssue", readOnly)).toEqual({
      decision: "ask",
    });
  });

  it("connecteur sans réglage (champ présent) : annoté lecture seule auto, sinon demandé", () => {
    const p = policy({ connectorLevels: { slack: "auto" } });
    expect(decideToolUse(p, "mcp__atlassian__search", readOnly)).toEqual({ decision: "none" });
    expect(decideToolUse(p, "mcp__atlassian__create", safe)).toEqual({ decision: "ask" });
  });

  it("champ absent : ancienne règle (allowedTools / politique), annotation sans effet dans la garde", () => {
    expect(decideToolUse(policy(), "mcp__atlassian__search", readOnly)).toEqual({
      decision: "ask",
    });
    expect(
      decideToolUse(
        policy({ allowedTools: ["mcp__atlassian__search"] }),
        "mcp__atlassian__search",
        safe,
      ),
    ).toEqual({ decision: "none" });
  });

  it("un serveur non relié (ou interne) n'est jamais un connecteur", () => {
    const p = policy({
      connectorLevels: { open_space: "auto", "open-space": "auto", ghost: "auto" },
    });
    expect(decideToolUse(p, "mcp__ghost__x", safe)).toEqual({ decision: "ask" });
    expect(decideToolUse(p, "mcp__open_space__x", safe)).toEqual({ decision: "ask" });
  });

  it("un niveau hérité du prototype (constructor) n'est pas lu", () => {
    const p = policy({ connectorIds: ["constructor"], connectorLevels: {} });
    expect(decideToolUse(p, "mcp__constructor__x", safe)).toEqual({ decision: "ask" });
  });

  it("le confinement, l'outil interdit et le fichier auto-exécuté passent avant", () => {
    const p = policy({ connectorLevels: { atlassian: "auto" }, requestableTools: [] });
    expect(decideToolUse(p, "Bash", safe)).toMatchObject({ decision: "deny", cause: "forbidden" });
    expect(
      decideToolUse(p, "mcp__atlassian__x", { ...safe, writesAutoExecutedFile: true }),
    ).toEqual({
      decision: "ask",
    });
  });
});
