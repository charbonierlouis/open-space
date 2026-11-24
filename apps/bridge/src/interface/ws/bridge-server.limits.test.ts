import {
  HANDSHAKE_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../../infrastructure/config/load-config";
import { createTestBridgeServer as createBridgeServer } from "./testing/test-bridge-server";
import type { BridgeServer } from "./bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const MAX_PENDING = 8;

let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];

function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: ORIGIN });
  sockets.push(ws);
  const messages: BridgeEvent[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString()) as BridgeEvent));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  const closed = new Promise<number>((resolve) => ws.once("close", (code) => resolve(code)));
  const nextMessage = () =>
    new Promise<BridgeEvent>((resolve) => {
      if (messages.length > 0) return resolve(messages.shift()!);
      ws.once("message", () => resolve(messages.shift()!));
    });
  return { ws, messages, opened, closed, nextMessage };
}

const hello = JSON.stringify({
  type: "app.hello",
  protocolVersion: PROTOCOL_VERSION,
  token: TOKEN,
});

async function start(): Promise<BridgeServer> {
  server = await createBridgeServer({ ...loadConfig({}), port: 0, token: TOKEN });
  return server;
}

/** Ouvre `n` connexions sans hello et attend qu'elles soient ouvertes. */
async function openPending(port: number, n: number) {
  const list = Array.from({ length: n }, () => connect(port));
  await Promise.all(list.map((c) => c.opened));
  return list;
}

afterEach(async () => {
  vi.useRealTimers();
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
});

describe("limite des connexions non authentifiées", () => {
  it("accepte 8 connexions en attente, refuse la 9e avec 1013", async () => {
    const s = await start();
    const pending = await openPending(s.port, MAX_PENDING);
    for (const c of pending) expect(c.ws.readyState).toBe(WebSocket.OPEN);

    const ninth = connect(s.port);
    await ninth.opened.catch(() => undefined);
    expect(await ninth.closed).toBe(1013);
  });

  it("n'affecte pas une session authentifiée existante", async () => {
    const s = await start();
    const authed = connect(s.port);
    await authed.opened;
    authed.ws.send(hello);
    await authed.nextMessage();
    await openPending(s.port, MAX_PENDING);

    const refused = connect(s.port);
    await refused.opened.catch(() => undefined);
    expect(await refused.closed).toBe(1013);

    const event = {
      type: "agent.message",
      agentId: "a1",
      taskId: "t1",
      text: "salut",
      truncated: false,
    } as const;
    s.broadcast(event);
    expect(await authed.nextMessage()).toEqual(event);
    expect(authed.ws.readyState).toBe(WebSocket.OPEN);
  });

  it("une connexion qui s'authentifie libère sa place", async () => {
    const s = await start();
    const pending = await openPending(s.port, MAX_PENDING);
    pending[0]!.ws.send(hello);
    await pending[0]!.nextMessage();

    const next = connect(s.port);
    await next.opened;
    next.ws.send(hello);
    expect(await next.nextMessage()).toMatchObject({ type: "bridge.hello" });
  });

  it("une connexion qui se ferme libère sa place", async () => {
    const s = await start();
    const pending = await openPending(s.port, MAX_PENDING);
    const closed = pending[0]!.closed;
    pending[0]!.ws.close();
    await closed;

    const next = connect(s.port);
    await next.opened;
    next.ws.send(hello);
    expect(await next.nextMessage()).toMatchObject({ type: "bridge.hello" });
  });

  it("un timeout de handshake libère la place", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const s = await start();
    const pending = Array.from({ length: MAX_PENDING }, () => connect(s.port));
    await vi.waitFor(
      () => expect(pending.every((c) => c.ws.readyState === WebSocket.OPEN)).toBe(true),
      { interval: 5 },
    );
    vi.advanceTimersByTime(HANDSHAKE_TIMEOUT_MS + 1);
    vi.useRealTimers();
    await Promise.all(pending.map((c) => c.closed));

    const next = connect(s.port);
    await next.opened;
    next.ws.send(hello);
    expect(await next.nextMessage()).toMatchObject({ type: "bridge.hello" });
  });
});

describe("taille maximale des messages", () => {
  it("premier message de 4 Ko + 1 avant appairage : close 1009", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send("x".repeat(4 * 1024 + 1));
    expect(await c.closed).toBe(1009);
  });

  it("un hello de 4 Ko exactement reste traité normalement", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send("x".repeat(4 * 1024));
    expect(await c.nextMessage()).toMatchObject({ type: "bridge.rejected" });
  });

  it("après appairage, un message de plus de 4 Ko est accepté (session conservée)", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(hello);
    await c.nextMessage();
    c.ws.send("x".repeat(8 * 1024));
    expect(await c.nextMessage()).toMatchObject({ type: "error" });
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });
});
