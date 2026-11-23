import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { MAX_EVENT_TEXT_LENGTH, type BridgeEvent } from "@open-space/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentRunner, type QueryFn, type TaskAssignCommand } from "./agent-runner";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-scen-")));
  mkdirSync(path.join(root, "projet"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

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

const agentOf = (id: string) => ({ ...assign().agent, id });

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

const toolUse = (name: string, input: unknown = {}, id = "u1") => ({
  type: "assistant",
  message: { content: [{ type: "tool_use", id, name, input }] },
});

/**
 * Faux `query()` piloté à la main : chaque appel crée une file de messages que le test alimente
 * (`push`), fait échouer (`fail`) ou termine (`end`). Ne réagit PAS à l'abort : permet de
 * simuler un SDK qui livre encore un message après l'interruption.
 */
function controlled() {
  const calls: Array<{ prompt: string; options?: Options }> = [];
  const handles: Array<{
    push: (m: unknown) => void;
    fail: (e: unknown) => void;
    end: () => void;
    closed: () => number;
  }> = [];
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    const queue: Array<{ kind: "msg" | "err" | "end"; value?: unknown }> = [];
    let wake: (() => void) | undefined;
    let closes = 0;
    const put = (item: (typeof queue)[number]) => {
      queue.push(item);
      wake?.();
    };
    handles.push({
      push: (value) => put({ kind: "msg", value }),
      fail: (value) => put({ kind: "err", value }),
      end: () => put({ kind: "end" }),
      closed: () => closes,
    });
    async function* gen() {
      for (;;) {
        while (queue.length === 0) await new Promise<void>((r) => (wake = r));
        const item = queue.shift()!;
        if (item.kind === "end") return;
        if (item.kind === "err") throw item.value;
        yield item.value as SDKMessage;
      }
    }
    return Object.assign(gen(), {
      close: () => {
        closes++;
      },
    }) as unknown as Query;
  };
  return { queryFn, calls, handles };
}

function setup(max = 3) {
  const events: BridgeEvent[] = [];
  const fake = controlled();
  const runner = new AgentRunner({
    workspaceRoot: root,
    maxConcurrentAgents: max,
    emit: (e) => events.push(e),
    queryFn: fake.queryFn,
  });
  /** Arrête le runner ; le faux SDK ne réagit pas à l'abort, on termine donc ses flux à la main. */
  const stop = async () => {
    const done = runner.shutdown();
    fake.handles.forEach((h) => h.end());
    await done;
  };
  const idle = () => vi.waitFor(() => expect(runner.activeCount).toBe(0));
  const finals = (taskId = "t1") =>
    events.filter(
      (e) => (e.type === "task.completed" || e.type === "task.failed") && e.taskId === taskId,
    );
  return { runner, events, idle, finals, stop, ...fake };
}

describe("invariant : exactement un événement final, puis agent à nouveau disponible", () => {
  type Scenario = {
    name: string;
    run: (ctx: ReturnType<typeof setup>) => Promise<void>;
    final: Partial<BridgeEvent>;
    lastStatus: string;
  };
  const scenarios: Scenario[] = [
    {
      name: "succès",
      run: async (c) => {
        c.handles[0]!.push(result());
        await c.idle();
      },
      final: { type: "task.completed" },
      lastStatus: "done",
    },
    {
      name: "error_max_turns",
      run: async (c) => {
        c.handles[0]!.push(result({ subtype: "error_max_turns", is_error: true }));
        await c.idle();
      },
      final: { type: "task.failed", reason: "max_turns" },
      lastStatus: "error",
    },
    {
      name: "exception du SDK",
      run: async (c) => {
        c.handles[0]!.fail(new Error("réseau coupé"));
        await c.idle();
      },
      final: { type: "task.failed", reason: "execution_error", message: "réseau coupé" },
      lastStatus: "error",
    },
    {
      name: "exception non-Error du SDK",
      run: async (c) => {
        c.handles[0]!.fail("boum");
        await c.idle();
      },
      final: { type: "task.failed", reason: "execution_error", message: "boum" },
      lastStatus: "error",
    },
    {
      name: "result is_error",
      run: async (c) => {
        c.handles[0]!.push(result({ is_error: true, result: "quota dépassé" }));
        await c.idle();
      },
      final: { type: "task.failed", reason: "execution_error", message: "quota dépassé" },
      lastStatus: "error",
    },
    {
      name: "flux terminé sans result",
      run: async (c) => {
        c.handles[0]!.end();
        await c.idle();
      },
      final: { type: "task.failed", reason: "execution_error" },
      lastStatus: "error",
    },
    {
      name: "interruption",
      run: async (c) => {
        c.runner.interrupt("a1");
        await c.idle();
      },
      final: { type: "task.failed", reason: "interrupted" },
      lastStatus: "idle",
    },
    {
      name: "interruption puis exception tardive",
      run: async (c) => {
        c.runner.interrupt("a1");
        c.handles[0]!.fail(new Error("abort tardif"));
        await c.idle();
        await new Promise((r) => setTimeout(r, 5));
      },
      final: { type: "task.failed", reason: "interrupted" },
      lastStatus: "idle",
    },
    {
      name: "interruption puis result tardif",
      run: async (c) => {
        c.runner.interrupt("a1");
        c.handles[0]!.push(result());
        await new Promise((r) => setTimeout(r, 5));
      },
      final: { type: "task.failed", reason: "interrupted" },
      lastStatus: "idle",
    },
    {
      name: "interruption puis result en erreur tardif",
      run: async (c) => {
        c.runner.interrupt("a1");
        c.handles[0]!.push(result({ subtype: "error_max_turns", is_error: true }));
        await new Promise((r) => setTimeout(r, 5));
      },
      final: { type: "task.failed", reason: "interrupted" },
      lastStatus: "idle",
    },
    {
      name: "result puis interruption tardive",
      run: async (c) => {
        c.handles[0]!.push(result());
        await c.idle();
        c.runner.interrupt("a1");
      },
      final: { type: "task.completed" },
      lastStatus: "done",
    },
  ];

  for (const scenario of scenarios) {
    it(scenario.name, async () => {
      const ctx = setup();
      ctx.runner.assign(assign());
      await scenario.run(ctx);

      expect(ctx.finals()).toEqual([expect.objectContaining(scenario.final)]);
      // task.started en tête, exactement un.
      expect(ctx.events[0]).toMatchObject({ type: "task.started", taskId: "t1" });
      expect(ctx.events.filter((e) => e.type === "task.started")).toHaveLength(1);
      expect(ctx.events.filter((e) => e.type === "task.rejected")).toHaveLength(0);
      // Dernier statut de l'agent.
      const statuses = ctx.events.filter((e) => e.type === "agent.status");
      expect(statuses.at(-1)).toMatchObject({ activity: scenario.lastStatus });
      // Le SDK termine son flux après le result / l'abort : la session SDK est alors fermée.
      ctx.handles[0]!.end();
      await vi.waitFor(() => expect(ctx.handles[0]!.closed()).toBeGreaterThanOrEqual(1));
      expect(ctx.finals()).toHaveLength(1);

      // L'agent est à nouveau disponible : un nouveau task.assign est accepté.
      expect(ctx.runner.activeCount).toBe(0);
      ctx.runner.assign(assign({ taskId: "t2" }));
      expect(ctx.events.at(-2)).toMatchObject({ type: "task.started", taskId: "t2" });
      expect(ctx.runner.activeCount).toBe(1);
      ctx.handles[1]!.push(result());
      await ctx.idle();
      expect(ctx.finals("t2")).toEqual([expect.objectContaining({ type: "task.completed" })]);
      // Aucun événement final supplémentaire pour t1 entre-temps.
      expect(ctx.finals()).toHaveLength(1);
    });
  }

  it("l'interruption n'émet rien d'autre après le task.failed + idle", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.runner.interrupt("a1");
    const n = ctx.events.length;
    ctx.handles[0]!.push({
      type: "assistant",
      message: { content: [{ type: "text", text: "tardif" }] },
    });
    ctx.handles[0]!.push(result());
    await new Promise((r) => setTimeout(r, 5));
    expect(ctx.events).toHaveLength(n);
  });
});

describe("refus typés", () => {
  const rejections = (events: BridgeEvent[]) =>
    events.flatMap((e) => (e.type === "task.rejected" ? [e] : []));

  it("agent_busy : même agent, autre tâche ; état inchangé", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const before = ctx.runner.activeCount;
    ctx.runner.assign(assign({ taskId: "t2" }));
    expect(rejections(ctx.events)).toEqual([
      expect.objectContaining({ taskId: "t2", agentId: "a1", reason: "agent_busy" }),
    ]);
    expect(ctx.runner.activeCount).toBe(before);
    expect(ctx.calls).toHaveLength(1);
    // Pas de task.started pour la tâche refusée.
    expect(ctx.events.some((e) => e.type === "task.started" && e.taskId === "t2")).toBe(false);
    await ctx.stop();
  });

  it("task_already_running : même taskId, même agent ou autre agent", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.runner.assign(assign());
    ctx.runner.assign(assign({ agent: agentOf("a2") }));
    expect(rejections(ctx.events).map((e) => e.reason)).toEqual([
      "task_already_running",
      "task_already_running",
    ]);
    await ctx.stop();
  });

  for (const max of [1, 2]) {
    it(`capacity_reached avec limite ${max}, slot libéré après fin`, async () => {
      const ctx = setup(max);
      for (let i = 0; i < max; i++) {
        ctx.runner.assign(assign({ taskId: `t${i}`, agent: agentOf(`a${i}`) }));
      }
      expect(ctx.runner.activeCount).toBe(max);
      ctx.runner.assign(assign({ taskId: "tx", agent: agentOf("ax") }));
      expect(rejections(ctx.events)).toEqual([
        expect.objectContaining({ taskId: "tx", agentId: "ax", reason: "capacity_reached" }),
      ]);
      expect(ctx.runner.activeCount).toBe(max);

      // Fin de la première tâche : le slot est libéré, ax est accepté.
      ctx.handles[0]!.push(result());
      ctx.handles[0]!.end(); // le SDK ferme son flux après le résultat
      await vi.waitFor(() => expect(ctx.runner.runningCount).toBe(max - 1));
      ctx.runner.assign(assign({ taskId: "ty", agent: agentOf("ax") }));
      expect(ctx.events.some((e) => e.type === "task.started" && e.taskId === "ty")).toBe(true);
      expect(rejections(ctx.events)).toHaveLength(1);
      await ctx.stop();
    });
  }

  it("après un résultat normal, l'agent est réassignable immédiatement (même capacité 1)", async () => {
    const ctx = setup(1);
    ctx.runner.assign(assign());
    ctx.handles[0]!.push(result());
    await ctx.idle();
    // Sans attendre l'arrêt de la boucle : le même agent puis la capacité sont disponibles.
    ctx.runner.assign(assign({ taskId: "t2" }));
    expect(rejections(ctx.events)).toEqual([]);
    expect(ctx.events.some((e) => e.type === "task.started" && e.taskId === "t2")).toBe(true);
    await ctx.stop();
  });

  it("après le résultat final, la boucle s'arrête sans attendre la fin du flux du SDK", async () => {
    const ctx = setup(1);
    ctx.runner.assign(assign());
    ctx.handles[0]!.push(result());
    // Le faux SDK ne termine pas son flux : la boucle doit sortir d'elle-même et fermer la requête.
    await vi.waitFor(() => expect(ctx.runner.runningCount).toBe(0));
    expect(ctx.handles[0]!.closed()).toBe(1);
    ctx.runner.assign(assign({ taskId: "t2" }));
    expect(ctx.events.some((e) => e.type === "task.started" && e.taskId === "t2")).toBe(true);
    await ctx.stop();
  });

  it("après interruption, le même agent reste occupé tant que sa boucle tourne", async () => {
    const ctx = setup(3);
    ctx.runner.assign(assign());
    ctx.runner.interrupt("a1");
    ctx.runner.assign(assign({ taskId: "t2" }));
    expect(rejections(ctx.events)).toEqual([
      expect.objectContaining({ taskId: "t2", reason: "agent_busy" }),
    ]);
    ctx.handles[0]!.end();
    await vi.waitFor(() => expect(ctx.runner.runningCount).toBe(0));
    ctx.runner.assign(assign({ taskId: "t3" }));
    expect(ctx.events.some((e) => e.type === "task.started" && e.taskId === "t3")).toBe(true);
    await ctx.stop();
  });

  it("ignore les messages produits à l'intérieur d'un sous-agent", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.handles[0]!.push({
      ...toolUse("Write", { file_path: "x.txt" }, "sub1"),
      parent_tool_use_id: "task1",
    });
    ctx.handles[0]!.push({
      type: "assistant",
      parent_tool_use_id: "task1",
      message: { content: [{ type: "text", text: "message du sous-agent" }] },
    });
    ctx.handles[0]!.push({
      ...toolUse("Read", { file_path: "a.txt" }, "main1"),
      parent_tool_use_id: null,
    });
    ctx.handles[0]!.push(result());
    await ctx.idle();
    const toolUses = ctx.events.filter((e) => e.type === "agent.tool_use");
    expect(toolUses.map((e) => (e as { toolUseId: string }).toolUseId)).toEqual(["main1"]);
    expect(ctx.events.some((e) => e.type === "agent.message")).toBe(false);
    await ctx.stop();
  });

  it("après interruption, le slot reste occupé jusqu'à l'arrêt réel de la boucle (capacité 1)", async () => {
    const ctx = setup(1);
    ctx.runner.assign(assign());
    ctx.runner.interrupt("a1");
    // Le faux SDK ne réagit pas à l'abort : le sous-processus « tourne » encore.
    ctx.runner.assign(assign({ taskId: "t2", agent: agentOf("a2") }));
    expect(rejections(ctx.events)).toEqual([
      expect.objectContaining({ taskId: "t2", reason: "capacity_reached" }),
    ]);
    // Fin réelle de la boucle : le slot est libre.
    ctx.handles[0]!.end();
    await vi.waitFor(() => expect(ctx.runner.runningCount).toBe(0));
    ctx.runner.assign(assign({ taskId: "t3", agent: agentOf("a3") }));
    expect(ctx.events.some((e) => e.type === "task.started" && e.taskId === "t3")).toBe(true);
    await ctx.stop();
  });

  it("shutdown : refuse les nouveaux assign et ne bloque pas au-delà du délai", async () => {
    const ctx = setup(2);
    ctx.runner.assign(assign());
    const done = ctx.runner.shutdown(20); // la boucle ne se termine pas : le délai tranche
    ctx.runner.assign(assign({ taskId: "t2", agent: agentOf("a2") }));
    expect(rejections(ctx.events)).toEqual([
      expect.objectContaining({
        reason: "capacity_reached",
        message: expect.stringContaining("arrêt"),
      }),
    ]);
    await done;
    ctx.handles[0]!.end();
  });

  it("un refus de cwd ne consomme pas de slot", () => {
    const ctx = setup(1);
    ctx.runner.assign(assign({ workingDirectory: ".." }));
    expect(rejections(ctx.events)).toEqual([
      expect.objectContaining({ reason: "invalid_working_directory" }),
    ]);
    expect(ctx.runner.activeCount).toBe(0);
    expect(ctx.calls).toHaveLength(0);
  });

  it("interrupt d'un agent sans tâche : événement error, rien d'autre", () => {
    const ctx = setup();
    ctx.runner.interrupt("fantome");
    expect(ctx.events).toEqual([expect.objectContaining({ type: "error", agentId: "fantome" })]);
  });
});

describe("options passées au SDK", () => {
  it("jamais de contournement des permissions, settingSources vide, cwd résolu", async () => {
    const ctx = setup();
    ctx.runner.assign(assign({ workingDirectory: "projet/../projet" }));
    const options = ctx.calls[0]!.options!;
    expect(ctx.calls[0]!.prompt).toBe("go");
    expect(options.cwd).toBe(path.join(root, "projet"));
    expect(options.settingSources).toEqual([]);
    expect(options.permissionMode).toBe("default");
    expect(options.hooks?.PreToolUse).toHaveLength(1);
    expect(options).not.toHaveProperty("allowDangerouslySkipPermissions");
    expect(options.permissionMode).not.toBe("bypassPermissions");
    expect(options.allowedTools).toEqual(["Read"]);
    expect(options.abortController).toBeInstanceOf(AbortController);
    expect(typeof options.canUseTool).toBe("function");
    await ctx.stop();
  });

  it("omet le modèle s'il est vide ou blanc, le transmet sinon (rogné)", async () => {
    const ctx = setup();
    ctx.runner.assign(assign({ agent: { ...agentOf("a1"), model: "" } }));
    ctx.runner.assign(assign({ taskId: "t2", agent: { ...agentOf("a2"), model: "   " } }));
    ctx.runner.assign(assign({ taskId: "t3", agent: { ...agentOf("a3"), model: " claude-x " } }));
    expect(ctx.calls[0]!.options).not.toHaveProperty("model");
    expect(ctx.calls[1]!.options).not.toHaveProperty("model");
    expect(ctx.calls[2]!.options?.model).toBe("claude-x");
    await ctx.stop();
  });

  it("prompt système : preset claude_code + append du prompt de l'agent", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.runner.assign(assign({ taskId: "t2", agent: { ...agentOf("a2"), systemPrompt: "  " } }));
    expect(ctx.calls[0]!.options?.systemPrompt).toEqual({
      type: "preset",
      preset: "claude_code",
      append: "Sois bref",
    });
    // Prompt vide : pas d'append.
    expect(ctx.calls[1]!.options?.systemPrompt).toEqual({
      type: "preset",
      preset: "claude_code",
    });
    await ctx.stop();
  });

  it("allowedTools = union de allowedTools et de la lecture seule en auto_read_only", async () => {
    const ctx = setup();
    ctx.runner.assign(
      assign({
        agent: { ...agentOf("a1"), allowedTools: ["Bash", "Read"], toolApproval: "auto_read_only" },
      }),
    );
    ctx.runner.assign(
      assign({
        taskId: "t2",
        agent: { ...agentOf("a2"), allowedTools: ["Bash"], toolApproval: "ask_always" },
      }),
    );
    expect(ctx.calls[0]!.options!.allowedTools).toEqual(["Bash", "Read", "Glob", "Grep", "LS"]);
    expect(ctx.calls[1]!.options!.allowedTools).toEqual(["Bash"]);
    await ctx.stop();
  });
});

describe("mapping d'activité", () => {
  const cases: Array<[string, unknown, string]> = [
    ["Read", { file_path: "a.ts" }, "reading"],
    ["Grep", { pattern: "foo" }, "reading"],
    ["Glob", { pattern: "*.ts" }, "reading"],
    ["Edit", { file_path: "a.ts" }, "editing"],
    ["Write", { file_path: "a.ts" }, "editing"],
    ["Bash", { command: "ls" }, "running_command"],
    ["WebFetch", { url: "http://x" }, "thinking"],
  ];
  for (const [tool, input, activity] of cases) {
    it(`${tool} → ${activity}`, async () => {
      const ctx = setup();
      ctx.runner.assign(assign());
      ctx.handles[0]!.push(toolUse(tool, input));
      await vi.waitFor(() =>
        expect(ctx.events.some((e) => e.type === "agent.tool_use")).toBe(true),
      );
      expect(ctx.events.at(-1)).toMatchObject({ type: "agent.status", activity, taskId: "t1" });
      expect(ctx.events.find((e) => e.type === "agent.tool_use")).toMatchObject({
        toolUseId: "u1",
        tool,
        input,
        truncated: false,
      });
      await ctx.stop();
    });
  }

  it("thinking non transmis ; tool_result → agent.tool_result puis retour à thinking", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.handles[0]!.push({
      type: "assistant",
      message: { content: [{ type: "thinking", thinking: "pensée secrète" }] },
    });
    ctx.handles[0]!.push(toolUse("Bash", { command: "ls" }));
    ctx.handles[0]!.push({
      type: "user",
      message: {
        content: [{ type: "tool_result", tool_use_id: "u1", content: "refusé", is_error: true }],
      },
    });
    await vi.waitFor(() =>
      expect(ctx.events.some((e) => e.type === "agent.tool_result")).toBe(true),
    );
    expect(JSON.stringify(ctx.events)).not.toContain("pensée secrète");
    const types = ctx.events.map((e) => e.type);
    expect(types).toEqual([
      "task.started",
      "agent.status", // thinking initial
      "agent.tool_use",
      "agent.status", // running_command
      "agent.tool_result",
      "agent.status", // retour à thinking
    ]);
    expect(ctx.events[3]).toMatchObject({ activity: "running_command" });
    expect(ctx.events[4]).toMatchObject({ toolUseId: "u1", isError: true, content: "refusé" });
    expect(ctx.events[5]).toMatchObject({ activity: "thinking" });
    await ctx.stop();
  });

  it("ignore les messages utilisateur sans tool_result et les types inconnus", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    const n = ctx.events.length;
    ctx.handles[0]!.push({ type: "user", message: { content: "texte brut" } });
    ctx.handles[0]!.push({ type: "user", message: { content: [{ type: "text", text: "x" }] } });
    ctx.handles[0]!.push({ type: "system", subtype: "init" });
    ctx.handles[0]!.push(result());
    await ctx.idle();
    expect(ctx.events.slice(n).map((e) => e.type)).toEqual(["task.completed", "agent.status"]);
  });
});

describe("troncature", () => {
  it("texte d'assistant, résultat d'outil et résultat final longs", async () => {
    const long = "x".repeat(MAX_EVENT_TEXT_LENGTH + 500);
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.handles[0]!.push({
      type: "assistant",
      message: { content: [{ type: "text", text: long }] },
    });
    ctx.handles[0]!.push(toolUse("Read", { file_path: "a" }));
    ctx.handles[0]!.push({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: "u1", content: long }] },
    });
    ctx.handles[0]!.push(result({ result: long }));
    await ctx.idle();
    const message = ctx.events.find((e) => e.type === "agent.message");
    expect(message).toMatchObject({ truncated: true });
    expect(message?.type === "agent.message" && message.text.length).toBe(MAX_EVENT_TEXT_LENGTH);
    const toolResult = ctx.events.find((e) => e.type === "agent.tool_result");
    expect(toolResult).toMatchObject({ truncated: true });
    expect(toolResult?.type === "agent.tool_result" && toolResult.content.length).toBe(
      MAX_EVENT_TEXT_LENGTH,
    );
    const done = ctx.events.find((e) => e.type === "task.completed");
    expect(done).toMatchObject({ truncated: true });
    expect(done?.type === "task.completed" && done.result.length).toBe(MAX_EVENT_TEXT_LENGTH);
  });

  it("message d'échec long tronqué", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.handles[0]!.fail(new Error("e".repeat(MAX_EVENT_TEXT_LENGTH * 2)));
    await ctx.idle();
    const failed = ctx.events.find((e) => e.type === "task.failed");
    expect(failed?.type === "task.failed" && failed.message.length).toBe(MAX_EVENT_TEXT_LENGTH);
  });

  it("input d'outil profondément imbriqué : chaînes profondes coupées, structure conservée", async () => {
    const long = "y".repeat(MAX_EVENT_TEXT_LENGTH + 1);
    const input = { a: { b: [{ c: { d: [long, 42, null, true] } }], court: "ok" } };
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.handles[0]!.push(toolUse("Edit", input));
    await vi.waitFor(() => expect(ctx.events.some((e) => e.type === "agent.tool_use")).toBe(true));
    const event = ctx.events.find((e) => e.type === "agent.tool_use");
    expect(event).toMatchObject({ truncated: true });
    const value = (event as { input: typeof input }).input;
    expect(value.a.b[0]!.c.d[0]).toHaveLength(MAX_EVENT_TEXT_LENGTH);
    expect(value.a.b[0]!.c.d.slice(1)).toEqual([42, null, true]);
    expect(value.a.court).toBe("ok");
    // L'input d'origine n'est pas muté.
    expect(input.a.b[0]!.c.d[0]).toHaveLength(MAX_EVENT_TEXT_LENGTH + 1);
    await ctx.stop();
  });

  it("entrée courte : truncated false ; référence circulaire sans plantage", async () => {
    const circular: Record<string, unknown> = { file_path: "a" };
    circular.self = circular;
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.handles[0]!.push(toolUse("Read", circular));
    await vi.waitFor(() => expect(ctx.events.some((e) => e.type === "agent.tool_use")).toBe(true));
    expect(ctx.events.find((e) => e.type === "agent.tool_use")).toMatchObject({
      input: { file_path: "a", self: "[circulaire]" },
      truncated: false,
    });
    await ctx.stop();
  });
});

describe("résilience", () => {
  it("un emit qui lève ne casse pas la session", async () => {
    const fake = controlled();
    const seen: string[] = [];
    const runner = new AgentRunner({
      workspaceRoot: root,
      maxConcurrentAgents: 1,
      emit: (e) => {
        seen.push(e.type);
        throw new Error("socket fermée");
      },
      queryFn: fake.queryFn,
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    runner.assign(assign());
    fake.handles[0]!.push(result());
    await vi.waitFor(() => expect(runner.activeCount).toBe(0));
    expect(seen).toContain("task.completed");
    spy.mockRestore();
  });

  it("queryFn qui lève de façon synchrone : task.failed unique, slot libéré", async () => {
    const events: BridgeEvent[] = [];
    const runner = new AgentRunner({
      workspaceRoot: root,
      maxConcurrentAgents: 1,
      emit: (e) => events.push(e),
      queryFn: () => {
        throw new Error("binaire introuvable");
      },
    });
    runner.assign(assign());
    await vi.waitFor(() => expect(runner.activeCount).toBe(0));
    expect(events.filter((e) => e.type === "task.failed")).toEqual([
      expect.objectContaining({ reason: "execution_error", message: "binaire introuvable" }),
    ]);
  });

  it("shutdown interrompt toutes les sessions et attend la fin", async () => {
    const ctx = setup();
    ctx.runner.assign(assign());
    ctx.runner.assign(assign({ taskId: "t2", agent: agentOf("a2") }));
    const done = ctx.runner.shutdown();
    // Les boucles de lecture sont bloquées : on les débloque comme le ferait l'abort du SDK.
    ctx.handles.forEach((h) => h.fail(new Error("aborted")));
    await done;
    expect(ctx.runner.activeCount).toBe(0);
    const interrupted = ctx.events.filter(
      (e) => e.type === "task.failed" && e.reason === "interrupted",
    );
    expect(interrupted).toHaveLength(2);
    expect(ctx.finals("t1")).toHaveLength(1);
    expect(ctx.finals("t2")).toHaveLength(1);
  });
});
