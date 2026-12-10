import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { PROTOCOL_VERSION, type BridgeEvent } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { QueryFn } from "../../infrastructure/claude-sdk/claude-agent-session-launcher";
import { loadConfig } from "../../infrastructure/config/load-config";
import type { BridgeServer } from "./bridge-server";
import { createTestBridgeServer } from "./testing/test-bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";

let root: string;
let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-ceo-")));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const DECISION = { kind: "assign", agentId: "a1", reason: "Il connaît le front" };
const result = (structured: unknown) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "",
  structured_output: structured,
  duration_ms: 5,
  num_turns: 1,
  total_cost_usd: 0.001,
  usage: { input_tokens: 1, output_tokens: 2 },
});

/** Faux SDK : un appel = une session ; `release()` laisse répondre les sessions en attente. */
function controlledSdk(structured: unknown = DECISION) {
  const calls: Array<{ options?: Options }> = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    async function* gen() {
      await gate;
      yield result(structured) as unknown as SDKMessage;
    }
    return Object.assign(gen(), { close: () => {} }) as unknown as Query;
  };
  return { queryFn, calls, release: () => release() };
}

async function start(queryFn: QueryFn, extra: Record<string, unknown> = {}) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root, ...extra },
    { queryFn, log: () => undefined },
  );
  return server;
}

async function authed(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: TOKEN }));
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(3));
  return { ws, messages };
}

const MEMBER = {
  agentId: "a1",
  name: "Camille",
  role: "Dév front",
  officeId: "o1",
  officeName: "Studio Web",
  project: "web",
  busy: false,
};
const decide = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "ceo.decide",
    requestId: "req-1",
    task: { id: "t1", title: "Corriger le bouton de paiement", description: "mobile" },
    team: [MEMBER],
    model: "",
    ...over,
  });
const types = (events: BridgeEvent[]) => events.slice(3).map((e) => e.type);

describe("ceo.decide via WebSocket", () => {
  it("ceo.thinking puis ceo.decided, diffusés à tous les onglets", async () => {
    const sdk = controlledSdk();
    const s = await start(sdk.queryFn);
    const a = await authed(s.port);
    const b = await authed(s.port);
    a.ws.send(decide());
    await vi.waitFor(() => expect(types(b.messages)).toEqual(["ceo.thinking"]));
    sdk.release();
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["ceo.thinking", "ceo.decided"]));
    expect(a.messages.at(-1)).toMatchObject({
      type: "ceo.decided",
      requestId: "req-1",
      taskId: "t1",
      decision: DECISION,
      usage: { inputTokens: 1, outputTokens: 2 },
    });
    await vi.waitFor(() => expect(types(b.messages)).toEqual(["ceo.thinking", "ceo.decided"]));
    // La session du CEO n'a aucun outil.
    expect(sdk.calls[0]!.options?.tools).toEqual([]);
    expect(sdk.calls[0]!.options?.allowedTools).toEqual([]);
  });

  it("ne compte pas dans la capacité et n'apparaît pas dans le snapshot", async () => {
    const sdk = controlledSdk();
    const s = await start(sdk.queryFn, { maxConcurrentAgents: 1 });
    const a = await authed(s.port);
    a.ws.send(decide());
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["ceo.thinking"]));
    const late = await authed(s.port);
    expect(late.messages[1]).toEqual({
      type: "bridge.snapshot",
      capacity: 1,
      running: [],
      finished: [],
    });
    sdk.release();
    await vi.waitFor(() => expect(types(a.messages)).toContain("ceo.decided"));
  });

  it("une réponse hors équipe donne ceo.failed invalid_decision", async () => {
    const sdk = controlledSdk({ kind: "assign", agentId: "inconnu", reason: "x" });
    const s = await start(sdk.queryFn);
    const a = await authed(s.port);
    a.ws.send(decide());
    sdk.release();
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["ceo.thinking", "ceo.failed"]));
    expect(a.messages.at(-1)).toMatchObject({ reason: "invalid_decision", requestId: "req-1" });
  });

  it("une seconde décision pendant la première : ceo_busy sans ceo.thinking", async () => {
    const sdk = controlledSdk();
    const s = await start(sdk.queryFn);
    const a = await authed(s.port);
    a.ws.send(decide());
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["ceo.thinking"]));
    a.ws.send(decide({ requestId: "req-2" }));
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["ceo.thinking", "ceo.failed"]));
    expect(a.messages.at(-1)).toMatchObject({ reason: "ceo_busy", requestId: "req-2" });
    expect(sdk.calls).toHaveLength(1);
    sdk.release();
    await vi.waitFor(() => expect(types(a.messages)).toContain("ceo.decided"));
  });

  it("demande hors contrat : ceo.failed invalid_request, aucune session, aucun ceo.thinking", async () => {
    const sdk = controlledSdk();
    const s = await start(sdk.queryFn);
    const a = await authed(s.port);
    a.ws.send(decide({ model: "--dangereux" }));
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["ceo.failed"]));
    expect(a.messages.at(-1)).toMatchObject({
      reason: "invalid_request",
      requestId: "req-1",
      taskId: "t1",
    });
    expect(sdk.calls).toHaveLength(0);
  });

  it("requestId illisible : error, aucune session", async () => {
    const sdk = controlledSdk();
    const s = await start(sdk.queryFn);
    const a = await authed(s.port);
    a.ws.send(decide({ requestId: "pas valide !" }));
    await vi.waitFor(() => expect(types(a.messages)).toEqual(["error"]));
    expect(a.messages.at(-1)).toMatchObject({ type: "error", taskId: "t1" });
    expect(sdk.calls).toHaveLength(0);
  });
});
