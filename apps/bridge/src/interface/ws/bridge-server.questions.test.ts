import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { AGENT_QUESTIONS_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

/** Bout en bout (#326) : l'agent (SDK simulé) appelle `ask_user` → `task.question`, puis rejeu. */
const TOKEN = "test-token";
let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-question-e2e-")));
  mkdirSync(path.join(root, "projet"));
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

type Handler = (args: unknown, extra: unknown) => Promise<unknown>;

/** Appelle `ask_user` s'il est exposé, puis rend un résultat normal (qui doit être ignoré). */
const askingQuery: QueryFn = (params) => {
  const questions = params.options?.mcpServers?.open_space_questions as unknown as
    { instance: { _registeredTools: Record<string, { handler: Handler }> } } | undefined;
  async function* gen() {
    await questions?.instance._registeredTools.ask_user!.handler({ question: "Quelle base ?" }, {});
    yield {
      type: "result",
      subtype: "success",
      is_error: false,
      result: "fini",
      duration_ms: 5,
      num_turns: 1,
      total_cost_usd: 0.001,
      usage: {
        input_tokens: 1,
        output_tokens: 2,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    } as unknown as SDKMessage;
  }
  return Object.assign(gen(), { close: () => {} }) as unknown as Query;
};

async function connect(protocolVersion: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${server!.port}`, { origin: "http://localhost:3000" });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion, token: TOKEN }));
  await vi.waitFor(() => expect(messages.some((m) => m.type === "bridge.snapshot")).toBe(true));
  return { ws, messages };
}

const assign = JSON.stringify({
  type: "task.assign",
  taskId: "t1",
  attemptId: "att-1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "x",
    allowedTools: [],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "go",
});

const startServer = async () => {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn: askingQuery, log: () => {} },
  );
};

const EXPECTED = {
  type: "task.question",
  taskId: "t1",
  agentId: "a1",
  attemptId: "att-1",
  question: "Quelle base ?",
};

describe("question d'un agent de bout en bout (#326)", () => {
  it("task.question remplace la fin de tâche et est rejouée à un onglet ouvert plus tard", async () => {
    await startServer();
    const first = await connect(PROTOCOL_VERSION);
    first.ws.send(assign);
    await vi.waitFor(() => expect(first.messages).toContainEqual(EXPECTED));
    await vi.waitFor(() =>
      expect(first.messages.at(-1)).toMatchObject({ type: "agent.status", activity: "idle" }),
    );
    expect(
      first.messages.some((m) => m.type === "task.completed" || m.type === "task.failed"),
    ).toBe(false);

    const late = await connect(PROTOCOL_VERSION);
    expect(late.messages.find((m) => m.type === "bridge.snapshot")).toMatchObject({
      running: [],
      finished: [EXPECTED],
    });
  });

  it("site plus ancien : l'outil n'est pas exposé, la tâche se termine normalement", async () => {
    await startServer();
    const old = await connect(AGENT_QUESTIONS_PROTOCOL_VERSION - 1);
    old.ws.send(assign);
    await vi.waitFor(() =>
      expect(old.messages.some((m) => m.type === "task.completed")).toBe(true),
    );
    expect(old.messages.some((m) => m.type === "task.question")).toBe(false);
  });
});
