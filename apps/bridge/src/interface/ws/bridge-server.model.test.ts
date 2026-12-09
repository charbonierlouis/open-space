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

describe("task.assign : modèle de l'agent jusqu'aux options du SDK (#125)", () => {
  it.each([
    ["opus", "opus"],
    ["haiku", "haiku"],
    ["", undefined],
  ])("modèle %j : options.model vaut %j", async (model, expected) => {
    const seen: (string | undefined)[] = [];
    const queryFn: QueryFn = (params) => {
      seen.push(params.options?.model);
      return fakeQuery([success])(params);
    };
    const s = await start(queryFn);
    const c = await authed(s.port);
    c.ws.send(
      assign({
        agent: {
          id: "a1",
          name: "Ada",
          systemPrompt: "x",
          allowedTools: ["Read"],
          toolApproval: "ask_always",
          model,
        },
      }),
    );
    await vi.waitFor(() => expect(types(c.messages)).toContain("task.completed"));
    expect(seen).toEqual([expected]);
  });
});
