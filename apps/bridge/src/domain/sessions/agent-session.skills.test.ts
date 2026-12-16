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

describe("AgentSession : niveaux des skills (#209)", () => {
  it("sans relèvement : la spécification d'origine", () => {
    expect(start().skillLevels).toBeUndefined();
    expect(start({ skillLevels: { deploy: "ask" } }).skillLevels).toEqual({ deploy: "ask" });
  });

  it("relever une skill la passe en auto, sans toucher la spécification reçue", () => {
    const s = start({ skillLevels: { deploy: "ask", jira: "never" } });
    s.raiseSkill("deploy");
    expect(s.skillLevels).toEqual({ deploy: "auto", jira: "never" });
    expect(s.spec.skillLevels).toEqual({ deploy: "ask", jira: "never" });
  });

  it("sans niveaux d'origine : crée le niveau de la seule skill relevée", () => {
    const s = start();
    s.raiseSkill("deploy");
    expect(s.skillLevels).toEqual({ deploy: "auto" });
  });
});
