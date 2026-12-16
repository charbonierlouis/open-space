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

describe("AgentSession : droits relevés pendant la session (#207)", () => {
  it("sans relèvement : la spécification d'origine", () => {
    const s = start({ connectorLevels: { slack: "ask" } });
    expect(s.allowedTools).toEqual(["Read"]);
    expect(s.connectorLevels).toEqual({ slack: "ask" });
  });

  it("relever un connecteur le passe en auto, sans toucher la spécification reçue", () => {
    const s = start({ connectorLevels: { slack: "ask", jira: "never" } });
    s.raiseConnector("slack");
    expect(s.connectorLevels).toEqual({ slack: "auto", jira: "never" });
    expect(s.spec.connectorLevels).toEqual({ slack: "ask", jira: "never" });
  });

  it("sans niveaux d'origine : les crée avec le seul connecteur relevé", () => {
    const s = start();
    s.raiseConnector("slack");
    expect(s.connectorLevels).toEqual({ slack: "auto" });
  });

  it("ajoute des outils exécutés sans demande, sans doublon", () => {
    const s = start();
    s.allowWithoutAsking(["Read", "Bash"]);
    s.allowWithoutAsking(["Bash"]);
    expect(s.allowedTools).toEqual(["Read", "Bash"]);
    expect(s.spec.allowedTools).toEqual(["Read"]);
  });
});
