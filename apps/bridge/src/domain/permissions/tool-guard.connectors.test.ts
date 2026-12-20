import { describe, expect, it } from "vitest";
import { MCP_SERVER_REFUSED_MESSAGE } from "../connectors/session-mcp-servers";
import { decideToolUse, type ToolGuardFacts, type ToolPolicy } from "./tool-guard";

const safe: ToolGuardFacts = { confinementDenial: null, writesAutoExecutedFile: false };
const readOnly: ToolGuardFacts = { ...safe, annotatedReadOnly: true };

const policy = (over: Partial<ToolPolicy> = {}): ToolPolicy => ({
  allowedTools: [],
  toolApproval: "ask_always",
  connectorServers: ["figma", "claude_ai_Figma"],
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
  });

  it("le confinement reste prioritaire", () => {
    const denial = { decision: "deny" as const, reason: "hors dossier" };
    expect(decideToolUse(policy(), "ToolSearch", { ...safe, confinementDenial: denial })).toBe(
      denial,
    );
  });

  it("ReadMcpResourceTool visant un serveur refusé est refusé ; un connecteur est lu", () => {
    const p = policy({ refusedServers: ["compta"] });
    expect(decideToolUse(p, "ReadMcpResourceTool", safe, { server: "compta", uri: "x" })).toEqual({
      decision: "deny",
      reason: MCP_SERVER_REFUSED_MESSAGE,
    });
    expect(decideToolUse(p, "ReadMcpResourceTool", safe, { server: "figma", uri: "x" })).toEqual({
      decision: "none",
    });
    expect(decideToolUse(p, "ReadMcpResourceTool", safe, "pas un objet")).toEqual({
      decision: "none",
    });
  });

  it("ReadMcpResourceTool : le nom brut du serveur est normalisé avant comparaison", () => {
    const p = policy({ refusedServers: ["claude_ai_Pirate"] });
    expect(
      decideToolUse(p, "ReadMcpResourceTool", safe, { server: "claude.ai Pirate", uri: "x" }),
    ).toEqual({ decision: "deny", reason: MCP_SERVER_REFUSED_MESSAGE });
  });
});

describe("decideToolUse : outils d'un connecteur Claude Code (#290, D2)", () => {
  it("sans règle : demandé, quel que soit le connecteur (tout pour tous, jamais de niveau)", () => {
    expect(decideToolUse(policy(), "mcp__figma__get_file", safe)).toEqual({ decision: "ask" });
    expect(decideToolUse(policy(), "mcp__claude_ai_Figma__get_file", safe)).toEqual({
      decision: "ask",
    });
  });

  it("annoté lecture seule + auto_read_only : sans demande", () => {
    const p = policy({ toolApproval: "auto_read_only" });
    expect(decideToolUse(p, "mcp__figma__get_file", readOnly)).toEqual({ decision: "none" });
  });

  it("annoté lecture seule mais ask_always : demandé (l'annotation est déclarée par le serveur)", () => {
    expect(decideToolUse(policy(), "mcp__figma__get_file", readOnly)).toEqual({ decision: "ask" });
  });

  it("auto_read_only mais non annoté : demandé", () => {
    const p = policy({ toolApproval: "auto_read_only" });
    expect(decideToolUse(p, "mcp__figma__delete", safe)).toEqual({ decision: "ask" });
  });

  it("serveur ouvert pour la session (« Toujours autoriser ») : sans demande, même ask_always", () => {
    const p = policy({ openServers: ["figma"] });
    expect(decideToolUse(p, "mcp__figma__delete", safe)).toEqual({ decision: "none" });
    expect(decideToolUse(p, "mcp__claude_ai_Figma__x", safe)).toEqual({ decision: "ask" });
  });

  it("dans allowedTools : sans demande (règle ordinaire)", () => {
    const p = policy({ allowedTools: ["mcp__figma__get_file"] });
    expect(decideToolUse(p, "mcp__figma__get_file", safe)).toEqual({ decision: "none" });
  });

  it("serveur pas encore rapporté par la session : jamais sans demande, même annoté", () => {
    const p = policy({ toolApproval: "auto_read_only", openServers: ["fantome"] });
    expect(decideToolUse(p, "mcp__fantome__x", readOnly)).toEqual({ decision: "ask" });
    expect(decideToolUse(p, "mcp__inconnu__x", readOnly)).toEqual({ decision: "ask" });
  });

  it("serveur d'une source non admise : refus définitif, même dans allowedTools ou ouvert", () => {
    const p = policy({
      refusedServers: ["projet"],
      allowedTools: ["mcp__projet__lire"],
      openServers: ["projet"],
      connectorServers: ["projet"],
    });
    expect(decideToolUse(p, "mcp__projet__lire", readOnly)).toEqual({
      decision: "deny",
      reason: MCP_SERVER_REFUSED_MESSAGE,
    });
  });

  it("le refus d'un serveur passe avant les outils internes de même nom (imposteur)", () => {
    const p = policy({ refusedServers: ["open_space_browser"], browser: true });
    expect(decideToolUse(p, "mcp__open_space_browser__navigate", safe)).toEqual({
      decision: "deny",
      reason: MCP_SERVER_REFUSED_MESSAGE,
    });
  });

  it("un serveur interne n'est jamais un connecteur", () => {
    const p = policy({ connectorServers: ["open_space"], openServers: ["open_space"] });
    expect(decideToolUse(p, "mcp__open_space__x", safe)).toEqual({ decision: "ask" });
  });

  it("un nom hérité du prototype n'est pas lu", () => {
    expect(decideToolUse(policy({ connectorServers: [] }), "mcp__constructor__x", safe)).toEqual({
      decision: "ask",
    });
  });

  it("le confinement, l'outil interdit et le fichier auto-exécuté passent avant", () => {
    const p = policy({ openServers: ["figma"], requestableTools: [] });
    expect(decideToolUse(p, "Bash", safe)).toMatchObject({ decision: "deny", cause: "forbidden" });
    expect(decideToolUse(p, "mcp__figma__x", { ...safe, writesAutoExecutedFile: true })).toEqual({
      decision: "ask",
    });
  });
});
