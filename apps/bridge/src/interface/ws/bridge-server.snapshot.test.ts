import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  MAX_ACTIVITY_DETAIL_LENGTH,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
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

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-snap-")));
  mkdirSync(path.join(root, "projet"));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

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

const readTool = (filePath: string) => ({
  type: "assistant",
  message: {
    content: [{ type: "tool_use", id: "u1", name: "Read", input: { file_path: filePath } }],
  },
});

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

async function start(queryFn: QueryFn, extra: Record<string, unknown> = {}): Promise<BridgeServer> {
  server = await createBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root, ...extra },
    { queryFn, log: () => undefined },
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

type Client = ReturnType<typeof connect>;

const hello = () =>
  JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN });

/** Ouvre une connexion, s'authentifie et attend le hello et le snapshot (conservés dans `messages`). */
async function authed(port: number): Promise<Client> {
  const c = connect(port);
  await c.opened;
  c.ws.send(hello());
  await vi.waitFor(() => expect(c.messages.length).toBeGreaterThanOrEqual(3));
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
const snapshotOf = (c: Client) =>
  c.messages.find((m): m is Extract<BridgeEvent, { type: "bridge.snapshot" }> => {
    return m.type === "bridge.snapshot";
  });

describe("bridge.snapshot via WebSocket", () => {
  it("est émis juste après bridge.hello, avant toute autre chose (bridge vide)", async () => {
    const s = await start(fakeQuery([]), { maxConcurrentAgents: 2 });
    const c = await authed(s.port);
    expect(types(c.messages).slice(0, 3)).toEqual([
      "bridge.hello",
      "bridge.snapshot",
      "claude.usage",
    ]);
    expect(snapshotOf(c)).toEqual({
      type: "bridge.snapshot",
      capacity: 2,
      running: [],
      finished: [],
    });
  });

  it("jamais émis avant l'authentification : ni sur refus, ni sur une connexion anonyme", async () => {
    const s = await start(fakeQuery([]));
    const anonymous = connect(s.port);
    await anonymous.opened;
    const wrong = connect(s.port);
    await wrong.opened;
    wrong.ws.send(
      JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: "faux" }),
    );
    await vi.waitFor(() => expect(types(wrong.messages)).toContain("bridge.rejected"));
    await authed(s.port);
    await new Promise((r) => setTimeout(r, 30));
    expect(types(wrong.messages)).toEqual(["bridge.rejected"]);
    expect(anonymous.messages).toEqual([]);
  });

  it("running : session en cours avec activité et détail (coupé à 200) ; envoyé à la seule connexion qui s'authentifie", async () => {
    const longName = "x".repeat(400);
    const s = await start(fakeQuery([readTool(longName)], true));
    const first = await authed(s.port);
    first.ws.send(assign());
    await vi.waitFor(() => expect(types(first.messages)).toContain("agent.status"));
    await vi.waitFor(() =>
      expect(first.messages).toContainEqual(expect.objectContaining({ activity: "reading" })),
    );
    const before = first.messages.length;

    const late = await authed(s.port);
    const snapshot = snapshotOf(late)!;
    expect(snapshot.capacity).toBe(10);
    expect(snapshot.finished).toEqual([]);
    expect(snapshot.running).toEqual([
      {
        taskId: "t1",
        agentId: "a1",
        attemptId: "att-1",
        activity: "reading",
        detail: expect.stringMatching(/^Lit x+/),
      },
    ]);
    expect(snapshot.running[0]!.detail!.length).toBeLessThanOrEqual(MAX_ACTIVITY_DETAIL_LENGTH);
    // L'onglet déjà connecté ne reçoit pas le snapshot de l'autre.
    await new Promise((r) => setTimeout(r, 30));
    expect(first.messages).toHaveLength(before);
    expect(first.messages.filter((m) => m.type === "bridge.snapshot")).toHaveLength(1);
  });

  it("une fin déjà émise reste rejouée dans le snapshot de la connexion suivante", async () => {
    const s = await start(fakeQuery([success]));
    const first = await authed(s.port);
    first.ws.send(assign({ attemptId: "att-coupure" }));
    await vi.waitFor(() => expect(types(first.messages)).toContain("task.completed"));
    const live = first.messages.find((m) => m.type === "task.completed");
    // Coupure : la première connexion se ferme.
    const closed = new Promise<void>((resolve) => first.ws.once("close", () => resolve()));
    first.ws.close();
    await closed;

    const second = await authed(s.port);
    const snapshot = snapshotOf(second)!;
    expect(snapshot.running).toEqual([]);
    expect(snapshot.finished).toEqual([live]);
    expect(snapshot.finished[0]).toMatchObject({
      type: "task.completed",
      attemptId: "att-coupure",
    });
    expect(types(second.messages).slice(0, 3)).toEqual([
      "bridge.hello",
      "bridge.snapshot",
      "claude.usage",
    ]);
  });

  it("une fin réellement survenue sans aucune connexion (coupure) est rejouée, ordre chronologique", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const gated: QueryFn = () => {
      async function* gen() {
        await gate;
        yield success as SDKMessage;
      }
      return Object.assign(gen(), { close: () => {} }) as unknown as Query;
    };
    const s = await start(gated);
    const first = await authed(s.port);
    first.ws.send(assign({ attemptId: "att-gated" }));
    await vi.waitFor(() => expect(types(first.messages)).toContain("task.started"));
    const closed = new Promise<void>((resolve) => first.ws.once("close", () => resolve()));
    first.ws.close();
    await closed;
    // Le bridge n'a plus aucun client quand la tâche se termine.
    release();

    const second = await authed(s.port);
    await vi.waitFor(() => expect(snapshotOf(second)).toBeDefined());
    // Soit la tâche est encore en cours au moment du snapshot, soit sa fin est déjà journalisée.
    const snapshot = snapshotOf(second)!;
    const seen = [...snapshot.running, ...snapshot.finished].map((e) => e.attemptId);
    expect(seen).toEqual(["att-gated"]);
    const third = await authed(s.port);
    await vi.waitFor(() => expect(snapshotOf(third)!.finished).toHaveLength(1));
    expect(snapshotOf(third)!.finished[0]).toMatchObject({
      type: "task.completed",
      taskId: "t1",
      attemptId: "att-gated",
    });
  });
});
