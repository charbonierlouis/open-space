import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type {
  LaunchRequest,
  McpServerState,
  SessionCallbacks,
} from "../../application/ports/agent-session-launcher";
import {
  ClaudeAgentSessionLauncher,
  type QueryFn,
  type SessionPrompt,
} from "./claude-agent-session-launcher";

const callbacks = (reported: McpServerState[][]): SessionCallbacks => ({
  guard: async () => ({ decision: "none" }),
  askPermission: async () => ({ behavior: "allow" }),
  recordVerdict: () => ({ accepted: true }),
  declareDeliverable: () => ({ accepted: true }),
  reportMcpServers: (states) => reported.push([...states]),
  runBrowserTool: async () => ({ ok: false, message: "" }),
});

type StatusAnswer = Awaited<ReturnType<Query["mcpServerStatus"]>>;

/**
 * Faux `query()` : la session dure jusqu'à une interrogation de plus que les réponses fournies. Le
 * suivi étant séquentiel, toutes les réponses ont alors été relayées, sans dépendre d'une durée.
 * Suppose que le suivi ne conclut pas avant : moins de 3 tours stables de suite parmi les réponses,
 * et moins de 16 réponses.
 */
function fakeQuery(statuses: StatusAnswer[]) {
  const calls: Array<{ prompt: SessionPrompt; options?: Options }> = [];
  let n = 0;
  let endSession!: () => void;
  const allAnswersRelayed = new Promise<void>((resolve) => (endSession = resolve));
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    async function* gen() {
      yield { type: "system", subtype: "init" } as unknown as SDKMessage;
      // La session dure : le suivi des serveurs s'arrête à sa fin.
      await allAnswersRelayed;
      yield {
        type: "assistant",
        message: { content: [{ type: "text", text: "a" }] },
      } as SDKMessage;
    }
    return Object.assign(gen(), {
      close: () => {},
      mcpServerStatus: async () => {
        n += 1;
        if (n > statuses.length) endSession();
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

  it("verrous gérés : crochets et règles de permission de l'utilisateur sans effet", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    await drain(launcher.launch(request(), callbacks([]), new AbortController().signal));
    expect(f.calls[0]!.options!.managedSettings).toEqual({
      allowManagedHooksOnly: true,
      allowManagedPermissionRulesOnly: true,
    });
  });

  it("aucune auto-approbation côté moteur : pas d'allowedTools, tout passe par la garde et canUseTool", async () => {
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
    expect(f.calls[0]!.options!.allowedTools).toBeUndefined();
  });

  it("plugins activés par l'utilisateur coupés, sauf ceux reliés à l'agent", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, {
      statusRetryDelayMs: 1,
      userMcp: () => ({
        mode: "user",
        plugins: [
          { id: "formatter@outils", installPath: "/p/formatter" },
          { id: "lint@outils", installPath: "/p/lint" },
        ],
      }),
    });
    await drain(
      launcher.launch(
        request({ tools: [{ kind: "plugin", id: "t1", path: "/p/lint" }] }),
        callbacks([]),
        new AbortController().signal,
      ),
    );
    const options = f.calls[0]!.options!;
    expect(options.settings).toEqual({ enabledPlugins: { "formatter@outils": false } });
    expect(options.plugins).toEqual([{ type: "local", path: "/p/lint" }]);
  });

  it("politique gérée qui ne retient pas nos verrous : session isolée, seuls les connecteurs claude.ai", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, {
      statusRetryDelayMs: 1,
      userMcp: () => ({ mode: "isolated", plugins: [{ id: "formatter@outils" }] }),
    });
    await drain(launcher.launch(request(), callbacks([]), new AbortController().signal));
    const options = f.calls[0]!.options!;
    expect(options.settingSources).toEqual([]);
    expect(options.strictMcpConfig).toBe(true);
    expect(options.permissionMode).toBe("default");
    expect(options).not.toHaveProperty("settings");
  });

  it("la provenance vue par le crochet suit l'appel jusqu'à canUseTool (même tool_use_id), une seule fois", async () => {
    const f = fakeQuery([[]]);
    const launcher = new ClaudeAgentSessionLauncher(f.queryFn, { statusRetryDelayMs: 1 });
    const guarded: unknown[] = [];
    const asked: unknown[] = [];
    const cb: SessionCallbacks = {
      ...callbacks([]),
      guard: async (call) => {
        guarded.push(call);
        return { decision: "ask" };
      },
      askPermission: async (ask) => {
        asked.push(ask);
        return { behavior: "allow" };
      },
    };
    await drain(launcher.launch(request(), cb, new AbortController().signal));
    const options = f.calls[0]!.options!;
    const hook = options.hooks!.PreToolUse![0]!.hooks[0]!;
    const signal = new AbortController().signal;
    await hook(
      {
        hook_event_name: "PreToolUse",
        tool_name: "mcp__a__b__c",
        tool_input: {},
        tool_use_id: "u1",
        mcp_server: { name: "a__b", source: "user" },
      } as never,
      "u1",
      { signal },
    );
    await options.canUseTool!("mcp__a__b__c", {}, { signal, toolUseID: "u1" } as never);
    expect(guarded).toEqual([
      { tool: "mcp__a__b__c", input: {}, mcpServer: { name: "a__b", source: "user" } },
      { tool: "mcp__a__b__c", input: {}, mcpServer: { name: "a__b", source: "user" } },
    ]);
    expect(asked[0]).toMatchObject({ mcpServer: { name: "a__b", source: "user" } });
    // Rejouée sous un autre identifiant : plus aucune provenance (fermé par défaut côté garde).
    await options.canUseTool!("mcp__a__b__c", {}, { signal, toolUseID: "u2" } as never);
    expect(guarded[2]).not.toHaveProperty("mcpServer");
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
