import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PermissionResult, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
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
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-srvperm-")));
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
  total_cost_usd: 0,
  usage: {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
};

/** Faux SDK : demande la permission d'exécuter Bash, mémorise la décision, puis termine ou attend l'abort. */
function askingQuery(decisions: PermissionResult[], finish = true): QueryFn {
  return (params) => {
    const options = params.options!;
    async function* gen() {
      const decision = options.canUseTool!(
        "Bash",
        { command: "ls -la" },
        {
          signal: options.abortController!.signal,
          toolUseID: "u1",
          requestId: "sdk-request",
        },
      );
      decisions.push((await decision)!);
      if (finish) yield success as unknown as SDKMessage;
      else await new Promise<void>(() => {});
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
  await vi.waitFor(() => expect(c.messages[0]).toMatchObject({ type: "bridge.hello" }));
  return c;
}

const assign = JSON.stringify({
  type: "task.assign",
  taskId: "t1",
  attemptId: "att-1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "go",
});

const requestOf = (messages: BridgeEvent[]) =>
  messages.find(
    (e): e is Extract<BridgeEvent, { type: "permission.request" }> =>
      e.type === "permission.request",
  );
const types = (events: BridgeEvent[]) => events.map((e) => e.type);

describe("permission.response via WebSocket", () => {
  it("allow débloque l'outil ; resolved est diffusé à toutes les sessions", async () => {
    const decisions: PermissionResult[] = [];
    const s = await start(askingQuery(decisions));
    const [a, b] = await Promise.all([authed(s.port), authed(s.port)]);
    a.ws.send(assign);
    await vi.waitFor(() => expect(requestOf(b.messages)).toBeDefined());
    const request = requestOf(a.messages)!;
    expect(request).toMatchObject({ tool: "Bash", title: "Exécuter : ls -la", taskId: "t1" });
    expect(decisions).toEqual([]); // l'outil attend toujours

    b.ws.send(
      JSON.stringify({ type: "permission.response", requestId: request.requestId, allow: true }),
    );
    await vi.waitFor(() => expect(types(a.messages)).toContain("task.completed"));
    expect(decisions).toEqual([{ behavior: "allow", updatedInput: { command: "ls -la" } }]);
    for (const c of [a, b]) {
      expect(c.messages).toContainEqual({
        type: "permission.resolved",
        requestId: request.requestId,
        agentId: "a1",
        taskId: "t1",
        outcome: "allowed",
      });
    }
    expect(logs.some((l) => l.includes("permission.request t1 Bash"))).toBe(true);
    expect(logs.some((l) => l.includes("permission.resolved t1 allowed"))).toBe(true);
  });

  it("deny bloque l'outil avec le message de l'utilisateur", async () => {
    const decisions: PermissionResult[] = [];
    const s = await start(askingQuery(decisions));
    const a = await authed(s.port);
    a.ws.send(assign);
    await vi.waitFor(() => expect(requestOf(a.messages)).toBeDefined());
    a.ws.send(
      JSON.stringify({
        type: "permission.response",
        requestId: requestOf(a.messages)!.requestId,
        allow: false,
        message: "Non merci",
      }),
    );
    await vi.waitFor(() => expect(types(a.messages)).toContain("task.completed"));
    expect(decisions).toEqual([{ behavior: "deny", message: "Non merci" }]);
  });

  it("requestId inconnu ou déjà résolu : error avec requestId, à l'émetteur seulement", async () => {
    const decisions: PermissionResult[] = [];
    const s = await start(askingQuery(decisions));
    const [a, b] = await Promise.all([authed(s.port), authed(s.port)]);
    a.ws.send(JSON.stringify({ type: "permission.response", requestId: "nope", allow: true }));
    await vi.waitFor(() =>
      expect(a.messages).toContainEqual({
        type: "error",
        message: "demande de permission inconnue ou déjà résolue",
        requestId: "nope",
      }),
    );

    // Déjà résolu : la seconde réponse reçoit l'erreur.
    a.ws.send(assign);
    await vi.waitFor(() => expect(requestOf(a.messages)).toBeDefined());
    const { requestId } = requestOf(a.messages)!;
    const answer = JSON.stringify({ type: "permission.response", requestId, allow: true });
    a.ws.send(answer);
    await vi.waitFor(() => expect(types(a.messages)).toContain("task.completed"));
    b.ws.send(answer);
    await vi.waitFor(() =>
      expect(b.messages).toContainEqual(expect.objectContaining({ type: "error", requestId })),
    );
    expect(a.messages.filter((e) => e.type === "error")).toHaveLength(1);
    expect(b.messages.filter((e) => e.type === "error" && e.requestId === "nope")).toHaveLength(0);
  });

  it("réémet les demandes en attente à une nouvelle connexion, après bridge.hello, à elle seule", async () => {
    const decisions: PermissionResult[] = [];
    const s = await start(askingQuery(decisions, false));
    const a = await authed(s.port);
    a.ws.send(assign);
    await vi.waitFor(() => expect(requestOf(a.messages)).toBeDefined());
    const original = requestOf(a.messages)!;
    const before = a.messages.length;

    const late = await authed(s.port);
    await vi.waitFor(() => expect(requestOf(late.messages)).toBeDefined());
    expect(types(late.messages).slice(0, 5)).toEqual([
      "bridge.hello",
      "bridge.snapshot",
      "claude.usage",
      "agent.status",
      "permission.request",
    ]);
    expect(late.messages[3]).toEqual({
      type: "agent.status",
      agentId: "a1",
      activity: "waiting_permission",
      detail: original.title,
      taskId: "t1",
    });
    expect(requestOf(late.messages)).toEqual(original);
    expect(a.messages).toHaveLength(before); // l'onglet existant n'a rien reçu de plus
  });
});
