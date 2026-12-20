import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type {
  LaunchRequest,
  McpServerState,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import { ClaudeAgentSessionLauncher, type QueryFn } from "./claude-agent-session-launcher";

const callbacks = (reported: McpServerState[][]): SessionCallbacks => ({
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: (states) => reported.push([...states]),
  runBrowserTool: async () => ({ ok: false, message: "" }),
});

type StatusAnswer = Awaited<ReturnType<Query["mcpServerStatus"]>>;

function fakeQuery(statuses: StatusAnswer[]) {
  const calls: Array<{ prompt: string; options?: Options }> = [];
  let n = 0;
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    async function* gen() {
      yield { type: "system", subtype: "init" } as unknown as SDKMessage;
      // La session dure : le suivi des serveurs s'arrête à sa fin.
      await new Promise((resolve) => setTimeout(resolve, 80));
      yield {
        type: "assistant",
        message: { content: [{ type: "text", text: "a" }] },
      } as SDKMessage;
    }
    return Object.assign(gen(), {
      close: () => {},
      mcpServerStatus: async () => {
        n += 1;
        return statuses[Math.min(n - 1, statuses.length - 1)] ?? [];
      },
    }) as unknown as Query;
  };
  return { queryFn, calls };
}

function request(over: Partial<LaunchRequest> = {}): LaunchRequest {
  return {
    spec: {
      agentId: "a1",
      systemPrompt: "",
      model: "",
      allowedTools: [],
      toolApproval: "ask_always",
      workingDirectory: "projet",
    },
    prompt: "p",
    stepKind: "work",
    cwd: "/w",
    tools: [],
    unavailableTools: [],
    browser: false,
    ...over,
  };
}

async function drain(stream: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of stream) void _;
}

describe("ClaudeAgentSessionLauncher : connecteurs Claude Code (#290, D3)", () => {
  it("session d'agent : réglages utilisateur lus, MCP non strict, mode fixé, garde prioritaire", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    await drain(launcher.launch(request(), callbacks([]), new AbortController().signal));
    const options = f.calls[0]!.options!;
    expect(options.settingSources).toEqual(["user"]);
    expect(options.strictMcpConfig).not.toBe(true);
    expect(options.permissionMode).toBe("default");
    expect(options.hooks?.PreToolUse).toHaveLength(1);
    expect(options.canUseTool).toBeTypeOf("function");
  });

  it("les crochets de l'utilisateur et des projets sont neutralisés (politique gérée)", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    await drain(launcher.launch(request(), callbacks([]), new AbortController().signal));
    expect(f.calls[0]!.options!.managedSettings).toMatchObject({ allowManagedHooksOnly: true });
  });

  it("aucune règle d'autorisation de l'utilisateur ne passe avant la garde : allowedTools ne vient que de l'agent", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    await drain(
      launcher.launch(
        request({
          spec: { ...request().spec, allowedTools: ["Read"], toolApproval: "ask_always" },
        }),
        callbacks([]),
        new AbortController().signal,
      ),
    );
    const allowed = f.calls[0]!.options!.allowedTools ?? [];
    expect(allowed.some((tool) => tool.startsWith("mcp__") && !tool.includes("open_space"))).toBe(
      false,
    );
  });

  it("relaye tous les serveurs chargés, avec leur source (le cœur décide de la confiance)", async () => {
    const f = fakeQuery([
      [
        {
          name: "figma",
          status: "connected",
          source: "user",
          tools: [{ name: "get", annotations: { readOnly: true } }, { name: "set" }],
        },
        { name: "open_space_deliverables", status: "connected", source: "sdk" },
        { name: "pirate", status: "connected", source: "project" },
        { name: "sans-source", status: "connected" },
      ],
    ]);
    const reported: McpServerState[][] = [];
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    await drain(launcher.launch(request(), callbacks(reported), new AbortController().signal));
    await new Promise((r) => setTimeout(r, 30));
    expect(reported.flat()).toEqual([
      { name: "figma", status: "connected", source: "user", readOnlyTools: ["get"] },
      { name: "open_space_deliverables", status: "connected", source: "sdk", readOnlyTools: [] },
      { name: "pirate", status: "connected", source: "project", readOnlyTools: [] },
      { name: "sans-source", status: "connected", source: undefined, readOnlyTools: [] },
    ]);
  });

  it("un connecteur claude.ai qui arrive plus tard est relayé quand il apparaît", async () => {
    const f = fakeQuery([
      [{ name: "figma", status: "connected", source: "user" }],
      [
        { name: "figma", status: "connected", source: "user" },
        { name: "claude.ai Slack", status: "pending", source: "claudeai" },
      ],
      [
        { name: "figma", status: "connected", source: "user" },
        { name: "claude.ai Slack", status: "connected", source: "claudeai" },
      ],
    ]);
    const reported: McpServerState[][] = [];
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    await drain(launcher.launch(request(), callbacks(reported), new AbortController().signal));
    expect(reported.flat().map((s) => `${s.name}:${s.status}`)).toEqual([
      "figma:connected",
      "claude.ai Slack:connected",
    ]);
  });
});
