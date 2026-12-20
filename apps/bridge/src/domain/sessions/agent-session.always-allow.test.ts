import { describe, expect, it } from "vitest";
import { SessionPool } from "./session-pool";
import type { SessionSpec } from "./session-spec";

const spec = (over: Partial<SessionSpec> = {}): SessionSpec => ({
  agentId: "a1",
  systemPrompt: "",
  model: "",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  workingDirectory: "projet",
  ...over,
});

const start = (over?: Partial<SessionSpec>) => new SessionPool(2).start("t1", "at1", spec(over));

describe("AgentSession : droits relevés pendant la session (#207, #290)", () => {
  it("sans relèvement : la spécification d'origine, aucun serveur ouvert", () => {
    const s = start();
    expect(s.allowedTools).toEqual(["Read"]);
    expect(s.mcpServers.openNames()).toEqual([]);
  });

  it("ouvrir un connecteur chargé ne vaut que pour la session et ne touche pas la spécification", () => {
    const s = start();
    s.mcpServers.report([{ name: "claude.ai Figma", source: "claudeai", readOnlyTools: [] }]);
    expect(s.mcpServers.open("claude_ai_Figma")).toBe(true);
    expect(s.mcpServers.openNames()).toEqual(["claude_ai_Figma"]);
    expect(s.spec.allowedTools).toEqual(["Read"]);
    // Une autre session de l'agent repart de zéro.
    expect(start().mcpServers.openNames()).toEqual([]);
  });

  it("ajoute des outils exécutés sans demande, sans doublon", () => {
    const s = start();
    s.allowWithoutAsking(["Read", "Bash"]);
    s.allowWithoutAsking(["Bash"]);
    expect(s.allowedTools).toEqual(["Read", "Bash"]);
    expect(s.spec.allowedTools).toEqual(["Read"]);
  });
});
