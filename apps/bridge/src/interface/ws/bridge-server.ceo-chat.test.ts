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
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-ceo-chat-")));
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  rmSync(root, { recursive: true, force: true });
});

const delta = (text: string) => ({
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
});
const success = {
  type: "result",
  subtype: "success",
  is_error: false,
  result: "ok",
  duration_ms: 5,
  num_turns: 1,
  total_cost_usd: 0.001,
  usage: { input_tokens: 1, output_tokens: 2 },
};

/** Faux SDK : un appel = une session ; `release()` la laisse répondre ; `closed` : session fermée. */
function controlledSdk() {
  const calls: Array<{ options?: Options }> = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let closed = 0;
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    async function* gen() {
      yield delta("Bonjour") as unknown as SDKMessage;
      await gate;
      yield delta(" à tous") as unknown as SDKMessage;
      yield success as unknown as SDKMessage;
    }
    return Object.assign(gen(), {
      close: () => {
        closed += 1;
      },
    }) as unknown as Query;
  };
  return { queryFn, calls, release: () => release(), closed: () => closed };
}

async function start(queryFn: QueryFn) {
  server = await createTestBridgeServer(
    { ...loadConfig({}), port: 0, token: TOKEN, workspaceRoot: root },
    { queryFn, log: () => undefined },
  );
  return server;
}

async function authed(port: number, protocolVersion = PROTOCOL_VERSION) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(JSON.stringify({ type: "app.hello", protocolVersion, token: TOKEN }));
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(3));
  return { ws, messages };
}

const context = {
  now: 1_700_000_000_000,
  timeZone: "Europe/Paris",
  offices: [{ officeId: "o1", name: "Studio", project: "web" }],
  team: [
    {
      agentId: "a1",
      name: "Ada",
      role: "Dév",
      officeId: "o1",
      officeName: "Studio",
      project: "web",
      busy: false,
    },
  ],
  tasks: [],
  tasksTruncated: false,
  routines: [],
  routinesTruncated: false,
};
const message = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "ceo.message",
    requestId: "m1",
    message: "Où en est-on ?",
    history: [],
    summary: "",
    context,
    model: "",
    ...over,
  });
const chatTypes = (events: BridgeEvent[]) =>
  events.map((e) => e.type).filter((t) => t.startsWith("ceo.") || t === "error");

describe("ceo.message via WebSocket (#126)", () => {
  it("répond à l'émetteur seul, au fil de l'eau, puis ceo.done ; les autres onglets ne reçoivent rien", async () => {
    const sdk = controlledSdk();
    const { port } = await start(sdk.queryFn);
    const a = await authed(port);
    const b = await authed(port);
    a.ws.send(message());
    await vi.waitFor(() => expect(chatTypes(a.messages)).toEqual(["ceo.delta"]));
    sdk.release();
    await vi.waitFor(() =>
      expect(chatTypes(a.messages)).toEqual(["ceo.delta", "ceo.delta", "ceo.done"]),
    );
    expect(a.messages.at(-1)).toMatchObject({
      type: "ceo.done",
      requestId: "m1",
      text: "Bonjour à tous",
      truncated: false,
    });
    expect(chatTypes(b.messages)).toEqual([]);
    // Session sans aucun outil du SDK.
    expect(sdk.calls[0]!.options?.tools).toEqual([]);
  });

  it("la fermeture de la connexion arrête la session sans rien émettre aux autres", async () => {
    const sdk = controlledSdk();
    const { port } = await start(sdk.queryFn);
    const a = await authed(port);
    const b = await authed(port);
    a.ws.send(message());
    await vi.waitFor(() => expect(chatTypes(a.messages)).toEqual(["ceo.delta"]));
    a.ws.close();
    await vi.waitFor(() =>
      expect(sdk.calls[0]!.options?.abortController?.signal.aborted).toBe(true),
    );
    sdk.release();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(chatTypes(b.messages)).toEqual([]);
  });

  it("ceo.chat_cancel : ceo.chat_failed cancelled", async () => {
    const sdk = controlledSdk();
    const { port } = await start(sdk.queryFn);
    const a = await authed(port);
    a.ws.send(message());
    await vi.waitFor(() => expect(chatTypes(a.messages)).toEqual(["ceo.delta"]));
    a.ws.send(JSON.stringify({ type: "ceo.chat_cancel", requestId: "m1" }));
    await vi.waitFor(() => expect(chatTypes(a.messages)).toContain("ceo.chat_failed"));
    expect(a.messages.at(-1)).toMatchObject({ type: "ceo.chat_failed", reason: "cancelled" });
    sdk.release();
  });

  it("commande hors bornes : ceo.chat_failed invalid_request, aucune session", async () => {
    const sdk = controlledSdk();
    const { port } = await start(sdk.queryFn);
    const a = await authed(port);
    a.ws.send(message({ message: "   " }));
    await vi.waitFor(() => expect(chatTypes(a.messages)).toEqual(["ceo.chat_failed"]));
    expect(a.messages.at(-1)).toMatchObject({ reason: "invalid_request", requestId: "m1" });
    expect(sdk.calls).toHaveLength(0);
  });

  it("connexion négociée en v16 : error, aucune session", async () => {
    const sdk = controlledSdk();
    const { port } = await start(sdk.queryFn);
    const a = await authed(port, 16);
    a.ws.send(message());
    await vi.waitFor(() => expect(a.messages.at(-1)).toMatchObject({ type: "error" }));
    expect(sdk.calls).toHaveLength(0);
  });
});
