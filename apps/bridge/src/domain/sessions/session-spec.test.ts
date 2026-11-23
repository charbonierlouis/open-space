import { describe, expect, it } from "vitest";
import { modelOf, systemPromptAddition, type SessionSpec } from "./session-spec";

const spec = (over: Partial<SessionSpec> = {}): SessionSpec => ({
  agentId: "a1",
  systemPrompt: "Sois bref",
  model: "",
  allowedTools: ["Read"],
  toolApproval: "ask_always",
  workingDirectory: "projet",
  ...over,
});

describe("SessionSpec", () => {
  it("modèle : omis s'il est vide ou blanc, rogné sinon", () => {
    expect(modelOf(spec({ model: "" }))).toBeUndefined();
    expect(modelOf(spec({ model: "   " }))).toBeUndefined();
    expect(modelOf(spec({ model: " claude-x " }))).toBe("claude-x");
  });

  it("prompt système : ajouté tel quel s'il n'est pas blanc, absent sinon", () => {
    expect(systemPromptAddition(spec({ systemPrompt: "  Sois bref " }))).toBe("  Sois bref ");
    expect(systemPromptAddition(spec({ systemPrompt: "" }))).toBeUndefined();
    expect(systemPromptAddition(spec({ systemPrompt: "  \n " }))).toBeUndefined();
  });
});
