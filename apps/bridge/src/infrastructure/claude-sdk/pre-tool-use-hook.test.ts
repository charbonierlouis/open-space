import type { HookInput } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { ToolDecision } from "../../domain/permissions/tool-guard";
import { buildPreToolUseHook } from "./pre-tool-use-hook";

const run = async (decision: ToolDecision, hookInput?: Record<string, unknown>) => {
  const calls: unknown[] = [];
  const hook = buildPreToolUseHook(async (call) => {
    calls.push(call);
    return decision;
  });
  const input = hookInput ?? {
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: "ls" },
  };
  const out = await hook(input as unknown as HookInput, "u1", {
    signal: new AbortController().signal,
  });
  return { out, calls };
};

describe("buildPreToolUseHook", () => {
  it("aucune décision : sortie vide (allowedTools tranche)", async () => {
    const { out, calls } = await run({ decision: "none" });
    expect(out).toEqual({});
    expect(calls).toEqual([{ tool: "Bash", input: { command: "ls" } }]);
  });

  it("transmet la provenance du serveur MCP (mcp_server) à la garde, jamais déduite du nom d'outil", async () => {
    const { calls } = await run(
      { decision: "none" },
      {
        hook_event_name: "PreToolUse",
        tool_name: "mcp__a__b__c",
        tool_input: {},
        mcp_server: { name: "a__b", source: "user" },
      },
    );
    expect(calls).toEqual([
      { tool: "mcp__a__b__c", input: {}, mcpServer: { name: "a__b", source: "user" } },
    ]);
  });

  it("un outil sans mcp_server : aucune provenance transmise", async () => {
    const { calls } = await run({ decision: "none" });
    expect(calls).toEqual([{ tool: "Bash", input: { command: "ls" } }]);
  });

  it("ask : force le passage par canUseTool (jamais allow)", async () => {
    expect((await run({ decision: "ask" })).out).toEqual({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" },
    });
  });

  it("deny : refus avec la raison", async () => {
    expect((await run({ decision: "deny", reason: "non" })).out).toEqual({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "non",
      },
    });
  });

  it("autre événement de hook : ignoré sans consulter la garde", async () => {
    const { out, calls } = await run(
      { decision: "deny", reason: "x" },
      { hook_event_name: "PostToolUse" },
    );
    expect(out).toEqual({});
    expect(calls).toEqual([]);
  });
});
