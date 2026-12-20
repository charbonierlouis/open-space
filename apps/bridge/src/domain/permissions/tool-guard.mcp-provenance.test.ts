import { describe, expect, it } from "vitest";
import { MCP_SERVER_REFUSED_MESSAGE } from "../connectors/session-mcp-servers";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const denied = { decision: "deny", reason: MCP_SERVER_REFUSED_MESSAGE };

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  ...over,
});

const call = (tool: string, name: string, source: string | undefined, over = {}) =>
  decideToolUse(policy(over), tool, { ...safe, mcpServer: { name, source } });

describe("garde D2 : la source se décide à l'appel lui-même (mcp_server du crochet)", () => {
  it("source non admise : refus, avant même le premier rapport de la session", () => {
    for (const source of ["project", "local", "dynamic", "agent", "inconnue", undefined]) {
      expect(call("mcp__pirate__x", "pirate", source)).toEqual(denied);
    }
  });

  it("source admise (user, claudeai, managed) : suit la règle ordinaire, sans rapport préalable", () => {
    for (const source of ["user", "claudeai", "managed", "enterprise"]) {
      expect(call("mcp__figma__x", "figma", source)).toEqual({ decision: "ask" });
    }
  });

  it("un serveur de nom réservé n'est jamais admis hors source sdk", () => {
    expect(call("mcp__open_space_browser__navigate", "open_space_browser", "user")).toEqual(denied);
    expect(call("mcp__open_space_browser__navigate", "open_space_browser", "plugin")).toEqual(
      denied,
    );
    expect(
      call("mcp__open_space_browser__navigate", "open_space_browser", "sdk", { browser: true }),
    ).toEqual({ decision: "none" });
  });

  it("un connecteur ouvert l'est pour sa source : un serveur plugin de même nom reste demandé", () => {
    const open = { connectorServers: ["figma"], openServers: ["figma"] };
    expect(call("mcp__figma__x", "figma", "user", open)).toEqual({ decision: "none" });
    expect(call("mcp__figma__x", "figma", "plugin", open)).toEqual({ decision: "ask" });
  });

  it("lecture seule annotée : seulement pour un connecteur, jamais pour un serveur plugin", () => {
    const readOnly = { ...safe, annotatedReadOnly: true };
    const p = policy({ toolApproval: "auto_read_only", connectorServers: ["figma"] });
    expect(
      decideToolUse(p, "mcp__figma__get", {
        ...readOnly,
        mcpServer: { name: "figma", source: "user" },
      }),
    ).toEqual({ decision: "none" });
    expect(
      decideToolUse(p, "mcp__figma__get", {
        ...readOnly,
        mcpServer: { name: "figma", source: "plugin" },
      }),
    ).toEqual({ decision: "ask" });
  });

  it("collision `a` / `a__b` : le serveur est celui du crochet, pas le premier segment du nom d'outil", () => {
    // `a` (source project) est refusé ; `a__b` (source user) est un connecteur ouvert.
    const p = {
      refusedServers: ["a"],
      connectorServers: ["a__b"],
      openServers: ["a__b"],
    };
    expect(call("mcp__a__b__c", "a__b", "user", p)).toEqual({ decision: "none" });
    expect(call("mcp__a__b__c", "a", "project", p)).toEqual(denied);
  });

  it("collision inverse : `a` est un connecteur ouvert, `a__b` est refusé", () => {
    const p = {
      refusedServers: ["a__b"],
      connectorServers: ["a"],
      openServers: ["a"],
    };
    expect(call("mcp__a__b__c", "a", "user", p)).toEqual({ decision: "none" });
    expect(call("mcp__a__b__c", "a__b", "project", p)).toEqual(denied);
  });
});

describe("garde D2 sans provenance (canUseTool) : fermé par défaut", () => {
  const known = (over: Partial<ToolPolicy> = {}) =>
    policy({ knownServers: ["figma", "a", "a__b"], connectorServers: ["figma"], ...over });

  it("un serveur jamais vu par la session est refusé", () => {
    expect(decideToolUse(known(), "mcp__fantome__x", safe)).toEqual(denied);
  });

  it("un serveur vu : règle ordinaire", () => {
    expect(decideToolUse(known(), "mcp__figma__x", safe)).toEqual({ decision: "ask" });
  });

  it("un serveur interne de la session n'a pas besoin d'avoir été rapporté", () => {
    expect(
      decideToolUse(known({ browser: true }), "mcp__open_space_browser__navigate", safe),
    ).toEqual({ decision: "none" });
  });

  it("nom ambigu (`a` et `a__b` vus) dont un candidat est refusé : refus", () => {
    expect(decideToolUse(known({ refusedServers: ["a__b"] }), "mcp__a__b__c", safe)).toEqual(
      denied,
    );
  });

  it("nom ambigu entre deux connecteurs : jamais sans demande", () => {
    const p = known({
      connectorServers: ["a", "a__b"],
      openServers: ["a", "a__b"],
      toolApproval: "auto_read_only",
    });
    expect(decideToolUse(p, "mcp__a__b__c", { ...safe, annotatedReadOnly: true })).toEqual({
      decision: "ask",
    });
  });
});
