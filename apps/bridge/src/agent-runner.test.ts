import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { BridgeEvent } from "@open-space/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AgentRunner, type QueryFn, type TaskAssignCommand } from "./agent-runner";
import { truncate, truncateDeep } from "./truncate";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-runner-")));
  mkdirSync(path.join(root, "projet"));
});

const assign = (over: Partial<TaskAssignCommand> = {}): TaskAssignCommand => ({
  type: "task.assign",
  taskId: "t1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "Sois bref",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "go",
  ...over,
});

/** Fabrique un faux `query()` qui rejoue des messages, puis reste bloqué si `hang`. */
function fakeQuery(messages: unknown[], opts: { hang?: boolean } = {}) {
  const calls: Array<{ prompt: string; options?: Options }> = [];
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    const signal = params.options?.abortController?.signal;
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
      if (opts.hang) {
        await new Promise<void>((_, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      }
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
  return { queryFn, calls };
}

const result = (over: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "fini",
  duration_ms: 12,
  num_turns: 2,
  total_cost_usd: 0.01,
  usage: {
    input_tokens: 1,
    output_tokens: 2,
    cache_read_input_tokens: 3,
    cache_creation_input_tokens: 4,
  },
  ...over,
});

function setup(messages: unknown[], opts: { hang?: boolean; max?: number } = {}) {
  const events: BridgeEvent[] = [];
  const fake = fakeQuery(messages, opts);
  const runner = new AgentRunner({
    workspaceRoot: root,
    maxConcurrentAgents: opts.max ?? 3,
    emit: (e) => events.push(e),
    queryFn: fake.queryFn,
  });
  return { runner, events, ...fake };
}

describe("AgentRunner", () => {
  it("normalise une tâche réussie", async () => {
    const { runner, events, calls } = setup([
      {
        type: "assistant",
        message: {
          content: [
            { type: "thinking", thinking: "secret" },
            { type: "text", text: "salut" },
            { type: "tool_use", id: "u1", name: "Edit", input: { file_path: "src/app.ts" } },
          ],
        },
      },
      {
        type: "user",
        message: {
          content: [
            { type: "tool_result", tool_use_id: "u1", content: [{ type: "text", text: "ok" }] },
          ],
        },
      },
      result(),
    ]);
    runner.assign(assign());
    await new Promise((r) => setTimeout(r, 10));
    expect(events.map((e) => e.type)).toEqual([
      "task.started",
      "agent.status",
      "agent.message",
      "agent.tool_use",
      "agent.status",
      "agent.tool_result",
      "agent.status",
      "task.completed",
      "agent.status",
    ]);
    expect(events[4]).toMatchObject({ activity: "editing", detail: "Édite src/app.ts" });
    expect(events[5]).toMatchObject({ toolUseId: "u1", content: "ok", isError: false });
    expect(events[7]).toMatchObject({
      usage: {
        inputTokens: 1,
        outputTokens: 2,
        cacheReadInputTokens: 3,
        cacheCreationInputTokens: 4,
        numTurns: 2,
      },
    });
    expect(calls[0]?.options).toMatchObject({
      cwd: path.join(root, "projet"),
      settingSources: [],
      allowedTools: ["Read"],
    });
    expect(calls[0]?.options?.permissionMode).toBe("default");
    expect(runner.activeCount).toBe(0);
  });

  it("refuse dans l'ordre : task_already_running, agent_busy, capacity_reached, cwd", () => {
    const { runner, events } = setup([], { hang: true, max: 1 });
    runner.assign(assign());
    runner.assign(assign());
    runner.assign(assign({ taskId: "t2" }));
    runner.assign(assign({ taskId: "t3", agent: { ...assign().agent, id: "a2" } }));
    runner.assign(assign({ taskId: "t4", workingDirectory: "../.." }));
    const reasons = events.flatMap((e) => (e.type === "task.rejected" ? [e.reason] : []));
    expect(reasons).toEqual([
      "task_already_running",
      "agent_busy",
      "capacity_reached",
      "agent_busy",
    ]);
    void runner.shutdown();
  });

  it("rejette un cwd hors racine ou via lien symbolique, sans révéler le chemin", () => {
    symlinkSync(tmpdir(), path.join(root, "evasion"));
    const { runner, events } = setup([]);
    for (const wd of ["..", "/etc", "evasion", "absent"]) {
      runner.assign(assign({ workingDirectory: wd }));
    }
    const rejected = events.filter((e) => e.type === "task.rejected");
    expect(rejected).toHaveLength(4);
    for (const e of rejected) {
      expect(e).toMatchObject({ reason: "invalid_working_directory" });
      expect(JSON.stringify(e)).not.toContain(tmpdir());
    }
  });

  it("interrompt : un seul événement final", async () => {
    const { runner, events } = setup([], { hang: true });
    runner.assign(assign());
    runner.interrupt("a1");
    await new Promise((r) => setTimeout(r, 10));
    expect(events.filter((e) => e.type === "task.failed")).toEqual([
      expect.objectContaining({ reason: "interrupted" }),
    ]);
    expect(events.at(-1)).toMatchObject({ type: "agent.status", activity: "idle" });
    runner.interrupt("a1");
    expect(events.at(-1)).toMatchObject({ type: "error", agentId: "a1" });
  });

  it("max_turns, erreur d'exécution et exception", async () => {
    for (const [messages, reason] of [
      [[result({ subtype: "error_max_turns", is_error: true })], "max_turns"],
      [
        [result({ subtype: "error_during_execution", is_error: true, errors: ["x"] })],
        "execution_error",
      ],
      [[], "execution_error"],
    ] as const) {
      const { runner, events } = setup([...messages]);
      runner.assign(assign());
      await new Promise((r) => setTimeout(r, 10));
      expect(events.filter((e) => e.type === "task.failed")).toEqual([
        expect.objectContaining({ reason }),
      ]);
      expect(events.at(-1)).toMatchObject({ activity: "error" });
      expect(runner.activeCount).toBe(0);
    }
  });
});

describe("truncate", () => {
  it("coupe les chaînes, récursivement", () => {
    expect(truncate("abcdef", 3)).toEqual({ value: "abc", truncated: true });
    expect(truncate("ab", 3)).toEqual({ value: "ab", truncated: false });
    expect(truncateDeep({ a: ["abcdef", 1], b: "x" }, 3)).toEqual({
      value: { a: ["abc", 1], b: "x" },
      truncated: true,
    });
  });
});
