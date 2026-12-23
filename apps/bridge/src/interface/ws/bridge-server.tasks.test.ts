import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer as createBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const logs: string[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-srv-")));
  mkdirSync(path.join(root, "projet"));
  logs.length = 0;
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const message = (text: string) => ({
  type: "assistant",
  message: { content: [{ type: "text", text }] },
});
const toolUse = {
  type: "assistant",
  message: {
    content: [{ type: "tool_use", id: "u1", name: "Read", input: { file_path: "a.txt" } }],
  },
};
const toolResult = {
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id: "u1", content: "contenu" }] },
};
const success = {
  type: "result",
  subtype: "success",
  is_error: false,
  result: "OK",
  duration_ms: 5,
  num_turns: 1,
  total_cost_usd: 0.001,
  usage: {
    input_tokens: 1,
    output_tokens: 2,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
};

/** Faux SDK : rejoue `messages` puis, si `hang`, attend l'abort (comme le vrai SDK). */
function fakeQuery(messages: unknown[], hang = false): QueryFn {
  return (params) => {
    const signal = params.options?.abortController?.signal;
    async function* gen() {
      for (const m of messages) yield m as SDKMessage;
      if (hang) {
        await new Promise<void>((resolve) => {
          if (signal?.aborted) resolve();
          signal?.addEventListener("abort", () => resolve());
        });
        throw new Error("aborted");
      }
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
}

/**
 * Faux SDK d'une étape de contrôle : appelle l'outil `submit_verdict` du serveur MCP en processus
 * reçu dans les options (comme le ferait le moteur), puis termine par `success`. Le gestionnaire est
 * lu dans le registre interne du serveur MCP : pas de transport MCP à monter dans ce test.
 */
function fakeCheckQuery(calls: unknown[], results: unknown[] = []): QueryFn {
  return (params) => {
    async function* gen() {
      const server = params.options?.mcpServers?.open_space as
        | {
            instance: {
              _registeredTools: Record<
                string,
                { handler: (a: unknown, e: unknown) => Promise<unknown> }
              >;
            };
          }
        | undefined;
      for (const args of calls) {
        results.push(await server?.instance._registeredTools.submit_verdict?.handler(args, {}));
      }
      yield success as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
}

async function start(queryFn: QueryFn): Promise<BridgeServer> {
  server = await createBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn, log: (line) => logs.push(line) },
  );
  return server;
}

function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  return { ws, messages, opened };
}

async function authed(port: number) {
  const c = connect(port);
  await c.opened;
  c.ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(c.messages).toHaveLength(3));
  expect(types(c.messages)).toEqual(["bridge.hello", "bridge.snapshot", "claude.usage"]);
  c.messages.length = 0;
  return c;
}

const assign = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "task.assign",
    taskId: "t1",
    attemptId: "att-1",
    agent: {
      id: "a1",
      name: "Ada",
      systemPrompt: "x",
      allowedTools: ["Read"],
      toolApproval: "ask_always",
      model: "",
    },
    workingDirectory: "projet",
    prompt: "go",
    ...over,
  });

const types = (events: BridgeEvent[]) => events.map((e) => e.type);

describe("task.assign : verdict d'étape de contrôle", () => {
  const finish = async (queryFn: QueryFn, over: Record<string, unknown>) => {
    const s = await start(queryFn);
    const c = await authed(s.port);
    c.ws.send(assign(over));
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.completed"));
    return c.messages.find((m) => m.type === "task.completed")!;
  };

  it("check : le task.completed porte le dernier verdict valide soumis par l'outil", async () => {
    const results: unknown[] = [];
    const done = await finish(
      fakeCheckQuery(
        [
          { verdict: "ko", comment: "Premier avis" },
          { verdict: "ok", comment: "" },
          { verdict: "ok", comment: "Après correction, c'est bon.\r\nMerci" },
        ],
        results,
      ),
      { stepKind: "check" },
    );
    expect(done).toMatchObject({
      type: "task.completed",
      result: "OK",
      verdict: { outcome: "ok", comment: "Après correction, c'est bon.\nMerci", missing: false },
    });
    // Le deuxième appel (invalide) est renvoyé à l'agent comme erreur d'outil.
    expect(results[1]).toMatchObject({ isError: true });
    expect(results[2]).not.toMatchObject({ isError: true });
  });

  it("check sans appel à l'outil : KO « manquant »", async () => {
    const done = await finish(fakeCheckQuery([]), { stepKind: "check" });
    expect(done).toMatchObject({
      type: "task.completed",
      verdict: { outcome: "ko", missing: true },
    });
  });

  it("work (par défaut) : pas de serveur de verdict, pas de verdict", async () => {
    let options: unknown;
    const queryFn: QueryFn = (params) => {
      options = params.options;
      return fakeQuery([success])(params);
    };
    const done = await finish(queryFn, {});
    expect(done).not.toHaveProperty("verdict");
    expect(Object.keys((options as { mcpServers?: object }).mcpServers ?? {})).toEqual([
      "open_space_questions",
      "open_space_deliverables",
    ]);
  });

  it("stepKind inconnu : error avec taskId, aucune session", async () => {
    const s = await start(fakeQuery([success]));
    const c = await authed(s.port);
    c.ws.send(assign({ stepKind: "review" }));
    await vi.waitFor(() => expect(types(c.messages)).toContain("error"));
    expect(c.messages[0]).toMatchObject({ type: "error", taskId: "t1" });
    expect(types(c.messages)).not.toContain("task.started");
  });
});

describe("task.assign via WebSocket", () => {
  it("diffuse task.started → … → task.completed à toutes les sessions authentifiées", async () => {
    const s = await start(fakeQuery([message("salut"), toolUse, toolResult, success]));
    const [a, b] = await Promise.all([authed(s.port), authed(s.port)]);
    const anonymous = connect(s.port);
    await anonymous.opened;

    a.ws.send(assign());
    await vi.waitFor(() => expect(types(b.messages)).toContain("task.completed"));
    await vi.waitFor(() => expect(types(a.messages)).toContain("task.completed"));

    const expected = [
      "task.started",
      "agent.status",
      "agent.message",
      "agent.tool_use",
      "agent.status",
      "agent.tool_result",
      "agent.status",
      "task.completed",
      "agent.status",
    ];
    expect(types(a.messages)).toEqual(expected);
    // La seconde session (qui n'a rien envoyé) reçoit exactement le même flux.
    expect(b.messages).toEqual(a.messages);
    expect(a.messages[0]).toMatchObject({
      type: "task.started",
      taskId: "t1",
      agentId: "a1",
      attemptId: "att-1",
    });
    expect(a.messages[7]).toMatchObject({
      type: "task.completed",
      attemptId: "att-1",
      result: "OK",
      usage: { inputTokens: 1, outputTokens: 2, numTurns: 1 },
    });
    expect(a.messages.at(-1)).toMatchObject({ type: "agent.status", activity: "done" });

    // Une session non authentifiée ne reçoit rien.
    await new Promise((r) => setTimeout(r, 30));
    expect(anonymous.messages).toEqual([]);
  });

  it("chaque action apparaît dans les logs du bridge", async () => {
    const s = await start(fakeQuery([message("salut"), toolUse, toolResult, success]));
    const c = await authed(s.port);
    c.ws.send(assign());
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.completed"));
    expect(logs).toEqual(
      expect.arrayContaining([
        "[a1] task.started t1",
        "[a1] status thinking",
        "[a1] message salut",
        "[a1] tool_use Read a.txt",
        "[a1] status reading Lit a.txt",
        "[a1] tool_result contenu",
        expect.stringMatching(/^\[a1\] task\.completed t1 \(1 tours/),
        "[a1] status done",
      ]),
    );
  });

  it("refus typé via WebSocket : task.rejected, aucune session démarrée", async () => {
    const s = await start(fakeQuery([], true));
    const c = await authed(s.port);
    c.ws.send(assign({ workingDirectory: ".." }));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    expect(c.messages[0]).toMatchObject({
      type: "task.rejected",
      reason: "invalid_working_directory",
      taskId: "t1",
      attemptId: "att-1",
    });
    c.ws.send(assign());
    c.ws.send(assign({ taskId: "t2" }));
    await vi.waitFor(() =>
      expect(c.messages.some((m) => m.type === "task.rejected" && m.reason === "agent_busy")).toBe(
        true,
      ),
    );
  });

  it("agent.interrupt via WebSocket : task.failed interrupted puis idle", async () => {
    const s = await start(fakeQuery([], true));
    const c = await authed(s.port);
    c.ws.send(assign());
    await vi.waitFor(() => expect(types(c.messages)).toContain("agent.status"));
    c.ws.send(JSON.stringify({ type: "agent.interrupt", agentId: "a1" }));
    await vi.waitFor(() => expect(c.messages.at(-1)).toMatchObject({ activity: "idle" }));
    expect(c.messages.filter((m) => m.type === "task.failed")).toEqual([
      expect.objectContaining({ reason: "interrupted", taskId: "t1" }),
    ]);
  });

  it("close() interrompt les sessions en cours et diffuse l'événement final", async () => {
    const s = await start(fakeQuery([], true));
    const c = await authed(s.port);
    c.ws.send(assign());
    await vi.waitFor(() => expect(types(c.messages)).toContain("agent.status"));
    await s.close();
    server = undefined;
    // L'événement final a été émis avant la coupure des connexions.
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.failed"));
    expect(c.messages.filter((m) => m.type === "task.failed")).toEqual([
      expect.objectContaining({ reason: "interrupted" }),
    ]);
    expect(logs).toContainEqual(expect.stringContaining("task.failed t1 interrupted"));
  });

  it("close() refuse les task.assign reçus pendant l'arrêt (aucun sous-processus orphelin)", async () => {
    // Faux SDK qui ignore l'abort jusqu'à `release()` : l'arrêt reste en cours pendant le test.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let starts = 0;
    const slow: QueryFn = () => {
      starts++;
      async function* gen() {
        await gate;
        yield* [] as SDKMessage[];
      }
      return Object.assign(gen(), { close: () => {} }) as unknown as Query;
    };
    const s = await start(slow);
    const c = await authed(s.port);
    c.ws.send(assign());
    await vi.waitFor(() => expect(types(c.messages)).toContain("agent.status"));
    const closing = s.close();
    c.ws.send(
      assign({
        taskId: "t2",
        agent: {
          id: "a2",
          name: "B",
          systemPrompt: "",
          allowedTools: [],
          toolApproval: "ask_always",
          model: "",
        },
      }),
    );
    await vi.waitFor(() =>
      expect(c.messages).toContainEqual(
        expect.objectContaining({
          type: "task.rejected",
          taskId: "t2",
          reason: "capacity_reached",
          message: expect.stringContaining("arrêt"),
        }),
      ),
    );
    expect(starts).toBe(1);
    release();
    await closing;
    server = undefined;
  });
});

describe("attemptId via WebSocket", () => {
  const errorsOf = (events: BridgeEvent[]) => events.filter((e) => e.type === "error");

  it.each([
    ["absent", undefined],
    ["vide", ""],
    ["trop long", "a".repeat(65)],
    ["avec des caractères interdits", "a b/../c"],
  ])("task.assign avec un attemptId %s : error (avec taskId), aucune session", async (_l, id) => {
    const queries: unknown[] = [];
    const spy: QueryFn = (params) => {
      queries.push(params);
      return fakeQuery([success])(params);
    };
    const s = await start(spy);
    const c = await authed(s.port);
    c.ws.send(assign({ attemptId: id }));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    expect(errorsOf(c.messages)).toEqual([
      expect.objectContaining({
        type: "error",
        taskId: "t1",
        message: expect.stringMatching(/attemptId/),
      }),
    ]);
    await new Promise((r) => setTimeout(r, 30));
    expect(c.messages).toHaveLength(1);
    expect(queries).toHaveLength(0);
    // Aucune session n'a été démarrée : la même tâche avec un attemptId valide démarre.
    c.ws.send(assign());
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.completed"));
  });

  it("l'attemptId est renvoyé tel quel dans task.started et task.completed", async () => {
    const s = await start(fakeQuery([success]));
    const c = await authed(s.port);
    c.ws.send(assign({ attemptId: "Att_9-z" }));
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.completed"));
    const started = c.messages.find((m) => m.type === "task.started");
    const completed = c.messages.find((m) => m.type === "task.completed");
    expect(started).toMatchObject({ attemptId: "Att_9-z" });
    expect(completed).toMatchObject({ attemptId: "Att_9-z" });
  });

  it("l'attemptId est renvoyé dans task.failed (interruption) et task.rejected (agent occupé)", async () => {
    const s = await start(fakeQuery([], true));
    const c = await authed(s.port);
    c.ws.send(assign({ attemptId: "first" }));
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.started"));
    c.ws.send(assign({ taskId: "t2", attemptId: "second" }));
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.rejected"));
    expect(c.messages.find((m) => m.type === "task.rejected")).toMatchObject({
      reason: "agent_busy",
      taskId: "t2",
      attemptId: "second",
    });
    c.ws.send(JSON.stringify({ type: "agent.interrupt", agentId: "a1" }));
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.failed"));
    expect(c.messages.find((m) => m.type === "task.failed")).toMatchObject({
      taskId: "t1",
      attemptId: "first",
    });
  });

  it("task.failed sur erreur du moteur porte l'attemptId", async () => {
    const failing: QueryFn = () => {
      async function* gen(): AsyncGenerator<SDKMessage> {
        yield* [] as SDKMessage[];
        throw new Error("boum");
      }
      return Object.assign(gen(), { close: () => {} }) as unknown as Query;
    };
    const s = await start(failing);
    const c = await authed(s.port);
    c.ws.send(assign({ attemptId: "att-err" }));
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.failed"));
    expect(c.messages.find((m) => m.type === "task.failed")).toMatchObject({
      reason: "execution_error",
      attemptId: "att-err",
    });
  });
});
