import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import {
  FakeCredentialStore,
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "../../testing/fake-tool-ports";
import { FakeMcpAuthDiscovery } from "../../testing/fake-oauth-ports";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const SECRET = "SUPER-SECRET-VALUE-123";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const logs: string[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-tools-")));
  mkdirSync(path.join(root, "projet"));
  logs.length = 0;
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const SUCCESS = {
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

const captured: Options[] = [];
const queryFn: QueryFn = (params) => {
  captured.push(params.options ?? {});
  async function* gen() {
    yield SUCCESS as unknown as SDKMessage;
  }
  return Object.assign(gen(), { close: () => {} }) as unknown as Query;
};

const STDIO = {
  kind: "connector",
  id: "github",
  name: "GitHub",
  transport: "stdio",
  command: "npx -y @acme/mcp@1.0.0",
};
const HTTP = {
  kind: "connector",
  id: "slack",
  name: "Slack",
  transport: "http",
  url: "https://mcp.example/x",
};

function adapters() {
  return {
    hasher: new FakeHasher(),
    resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }),
    registry: new FakeToolApprovalRegistry(),
    credentials: new FakeCredentialStore(),
    consent: new FakeLocalConsent(),
  };
}

async function start(tools = adapters()): Promise<BridgeServer> {
  captured.length = 0;
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    {
      queryFn,
      log: (line) => logs.push(line),
      tools,
      // Connecteur sans OAuth, sans requête réseau : le résultat ne dépend pas du réseau de l'exécutant (#191).
      oauth: { discovery: new FakeMcpAuthDiscovery() },
    },
  );
  return server;
}

async function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages).toHaveLength(3));
  messages.length = 0;
  return { ws, messages };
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

describe("outils via WebSocket (#117)", () => {
  it("tools.check : état adressé à l'émetteur seul, sans effet de bord", async () => {
    const tools = adapters();
    const s = await start(tools);
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(
      JSON.stringify({
        type: "tools.check",
        tools: [STDIO, HTTP, { ...STDIO, id: "x", command: "a;b" }],
      }),
    );
    await vi.waitFor(() => expect(a.messages).toHaveLength(1));
    expect(a.messages[0]).toEqual({
      type: "tools.checked",
      tools: [
        { toolId: "github", status: "unlinked" },
        { toolId: "slack", status: "unlinked" },
        expect.objectContaining({ toolId: "x", status: "invalid" }),
      ],
    });
    expect(b.messages).toEqual([]);
    expect(tools.consent.asked).toHaveLength(0);
  });

  it("tool.link : awaiting_local_approval diffusé, accord LOCAL, puis linked ; l'origine est affichée", async () => {
    const tools = adapters();
    const s = await start(tools);
    const a = await connect(s.port);
    const b = await connect(s.port);
    a.ws.send(JSON.stringify({ type: "tool.link", tool: HTTP }));
    await vi.waitFor(() => expect(b.messages).toHaveLength(1));
    expect(b.messages[0]).toMatchObject({
      type: "tool.status",
      toolId: "slack",
      status: "awaiting_local_approval",
    });
    expect(tools.consent.asked[0]!.lines.join("\n")).toContain(ORIGIN);
    // Aucun accord sans réponse locale.
    expect(tools.registry.approvals.size).toBe(0);

    tools.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    await vi.waitFor(() => expect(b.messages).toHaveLength(2));
    expect(b.messages[1]).toEqual({ type: "tool.status", toolId: "slack", status: "linked" });
    expect(JSON.stringify([a.messages, b.messages, logs])).not.toContain(SECRET);
  });

  it("task.assign avec outils : seuls les outils reliés atteignent le SDK, les autres sont dans unavailableTools", async () => {
    const tools = adapters();
    const s = await start(tools);
    const c = await connect(s.port);
    c.ws.send(JSON.stringify({ type: "tool.link", tool: HTTP }));
    await vi.waitFor(() => expect(tools.consent.asked).toHaveLength(1));
    tools.consent.answer({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    await vi.waitFor(() =>
      expect(c.messages.some((m) => m.type === "tool.status" && m.status === "linked")).toBe(true),
    );
    c.messages.length = 0;

    c.ws.send(assign({ tools: [HTTP, STDIO] }));
    await vi.waitFor(() => expect(c.messages.some((m) => m.type === "task.completed")).toBe(true));
    const started = c.messages.find((m) => m.type === "task.started");
    expect(started).toMatchObject({ unavailableTools: [{ toolId: "github", status: "unlinked" }] });
    expect(Object.keys(captured[0]!.mcpServers ?? {})).toEqual([
      "slack",
      "open_space_deliverables",
    ]);
    expect(captured[0]!.mcpServers?.slack).toMatchObject({
      type: "http",
      url: "https://mcp.example/x",
      headers: { Authorization: `Bearer ${SECRET}` },
    });
    expect(captured[0]!.strictMcpConfig).toBe(true);
    // Le secret n'a traversé ni le protocole ni le journal.
    expect(JSON.stringify([c.messages, logs])).not.toContain(SECRET);
    // task.assign n'a déclenché aucune invite.
    expect(tools.consent.asked).toHaveLength(1);
  });

  it("task.assign avec une liste d'outils mal formée : error avec taskId, aucune session", async () => {
    const s = await start();
    const c = await connect(s.port);
    c.ws.send(assign({ tools: "pas une liste" }));
    await vi.waitFor(() => expect(c.messages).toHaveLength(1));
    expect(c.messages[0]).toMatchObject({ type: "error", taskId: "t1" });
    expect(captured).toHaveLength(0);
  });
});
