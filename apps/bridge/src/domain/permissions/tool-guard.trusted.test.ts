import { describe, expect, it } from "vitest";
import { MCP_SERVER_REFUSED_MESSAGE } from "../connectors/session-mcp-servers";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  connectorServers: ["figma"],
  knownServers: ["figma"],
  trustedServers: ["figma"],
  ...over,
});

describe("decideToolUse : connecteur autorisé automatiquement (#296)", () => {
  it("tous ses outils passent sans demande, y compris en écriture", () => {
    expect(decideToolUse(policy(), "mcp__figma__create_frame", safe)).toEqual({ decision: "none" });
    expect(
      decideToolUse(policy(), "mcp__figma__create_frame", {
        ...safe,
        mcpServer: { name: "figma", source: "user" },
      }),
    ).toEqual({ decision: "none" });
  });

  it("un serveur non autorisé reste demandé", () => {
    expect(decideToolUse(policy({ trustedServers: [] }), "mcp__figma__x", safe)).toEqual({
      decision: "ask",
    });
    expect(decideToolUse(policy({ trustedServers: undefined }), "mcp__figma__x", safe)).toEqual({
      decision: "ask",
    });
  });

  it("serveur jamais vu : refusé même s'il est autorisé", () => {
    expect(decideToolUse(policy({ knownServers: [] }), "mcp__figma__x", safe)).toEqual({
      decision: "deny",
      reason: MCP_SERVER_REFUSED_MESSAGE,
    });
  });

  it("serveur refusé ou source non admise : refusé même s'il est autorisé", () => {
    expect(decideToolUse(policy({ refusedServers: ["figma"] }), "mcp__figma__x", safe)).toEqual({
      decision: "deny",
      reason: MCP_SERVER_REFUSED_MESSAGE,
    });
    expect(
      decideToolUse(policy(), "mcp__figma__x", {
        ...safe,
        mcpServer: { name: "figma", source: "project" },
      }),
    ).toEqual({ decision: "deny", reason: MCP_SERVER_REFUSED_MESSAGE });
  });

  it("nom ambigu (a / a__b) : pas de passe-droit, la règle ordinaire s'applique", () => {
    const p = policy({
      connectorServers: ["a", "a__b"],
      knownServers: ["a", "a__b"],
      trustedServers: ["a", "a__b"],
    });
    expect(decideToolUse(p, "mcp__a__b__c", safe)).toEqual({ decision: "ask" });
  });

  it("un plugin ne bénéficie jamais de l'autorisation d'un connecteur du même nom", () => {
    expect(
      decideToolUse(policy(), "mcp__figma__x", {
        ...safe,
        mcpServer: { name: "figma", source: "plugin" },
      }),
    ).toEqual({ decision: "ask" });
  });

  it("le confinement reste prioritaire", () => {
    const denial = { decision: "deny" as const, reason: "hors dossier" };
    expect(decideToolUse(policy(), "mcp__figma__x", { ...safe, confinementDenial: denial })).toBe(
      denial,
    );
  });

  it("un fichier auto-exécuté reste demandé", () => {
    expect(
      decideToolUse(policy(), "mcp__figma__x", { ...safe, writesAutoExecutedFile: true }),
    ).toEqual({ decision: "ask" });
  });
});
