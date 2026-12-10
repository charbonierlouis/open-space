import {
  HANDSHAKE_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { connect as netConnect, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Clock } from "../../application/ports/clock";
import type { Logger } from "../../application/ports/logger";
import { PAIRING_CODE_TTL_MS } from "../../domain/connection/pairing-desk";
import type { Scheduler } from "../../application/ports/scheduler";
import { loadConfig } from "../../infrastructure/config/load-config";
import { createTestBridgeServer as createBridgeServer } from "./testing/test-bridge-server";
import type { BridgeServer } from "./bridge-server";

const ORIGIN = "http://localhost:3000";
const TOKEN = "test-token";
const MAX_PENDING = 8;
const KB = 1024;

/** Faux scheduler : les tâches ne s'exécutent que quand le test le décide. */
class FakeScheduler implements Scheduler {
  readonly tasks: { delayMs: number; task: () => void; cancelled: boolean }[] = [];
  schedule(delayMs: number, task: () => void): () => void {
    // La minuterie de renouvellement du code d'appairage n'est pas une coupure de connexion.
    if (delayMs === PAIRING_CODE_TTL_MS) return () => undefined;
    const entry = { delayMs, task, cancelled: false };
    this.tasks.push(entry);
    return () => {
      entry.cancelled = true;
    };
  }
  /** Exécute toutes les tâches armées (non annulées). */
  runAll(): void {
    for (const t of this.tasks.splice(0)) if (!t.cancelled) t.task();
  }
}

class FakeClock implements Clock {
  constructor(public time = 1_000_000) {}
  now(): number {
    return this.time;
  }
}

/**
 * Client WebSocket « brut » sur un socket `net` : handshake fait à la main, aucune réponse
 * automatique à la trame de fermeture (client muet) et trames écrites octet par octet (trames
 * invalides possibles, ce que `ws` côté client refuse de produire).
 */
async function rawConnect(port: number): Promise<{ socket: Socket; closed: Promise<void> }> {
  const socket = netConnect(port, "127.0.0.1");
  rawSockets.push(socket);
  const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
  socket.on("error", () => undefined);
  await new Promise<void>((resolve) => socket.once("connect", resolve));
  socket.write(
    [
      "GET / HTTP/1.1",
      `Host: 127.0.0.1:${port}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
      "Sec-WebSocket-Version: 13",
      `Origin: ${ORIGIN}`,
      "",
      "",
    ].join("\r\n"),
  );
  await new Promise<void>((resolve) => socket.once("data", () => resolve()));
  return { socket, closed };
}

/** Trame texte masquée (charge utile < 126 octets). */
function maskedFrame(opcode: number, payload = ""): Buffer {
  const body = Buffer.from(payload);
  return Buffer.concat([Buffer.from([0x80 | opcode, 0x80 | body.length, 0, 0, 0, 0]), body]);
}

let server: BridgeServer | undefined;
const sockets: WebSocket[] = [];
const rawSockets: Socket[] = [];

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

async function start(
  options: { scheduler?: Scheduler; clock?: Clock; logger?: Logger } = {},
): Promise<BridgeServer> {
  server = await createBridgeServer({ ...loadConfig({}), port: 0, token: TOKEN }, options);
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
  for (const socket of rawSockets.splice(0)) socket.destroy();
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
    // bridge.hello, bridge.snapshot puis claude.usage.
    await authed.nextMessage();
    await authed.nextMessage();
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

  it("message binaire de plus de 4 Ko avant appairage : close 1009", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(Buffer.alloc(4 * KB + 1));
    expect(await c.closed).toBe(1009);
  });

  it("message fragmenté totalisant plus de 4 Ko avant appairage : close 1009", async () => {
    const s = await start();
    const c = connect(s.port);
    await c.opened;
    c.ws.send(Buffer.alloc(2.5 * KB, "x"), { fin: false });
    c.ws.send(Buffer.alloc(2.5 * KB, "x"), { fin: true });
    expect(await c.closed).toBe(1009);
  });

  it("un message de 4 Ko exactement n'est pas refusé pour sa taille", async () => {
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
    // bridge.hello, bridge.snapshot puis claude.usage.
    await c.nextMessage();
    await c.nextMessage();
    await c.nextMessage();
    c.ws.send("x".repeat(8 * 1024));
    expect(await c.nextMessage()).toMatchObject({ type: "error" });
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });
});

describe("robustesse des connexions refusées", () => {
  it("une trame invalide sur une connexion refusée (1013) ne fait pas planter le bridge", async () => {
    const s = await start();
    const pending = await openPending(s.port, MAX_PENDING);
    const ninth = await rawConnect(s.port);
    // Opcode réservé 3 : le récepteur de ws émet 'error' sur la connexion refusée.
    ninth.socket.write(maskedFrame(3));
    await ninth.closed;

    // Le serveur tourne toujours : une place libérée permet un appairage complet.
    const closed = pending[0]!.closed;
    pending[0]!.ws.close();
    await closed;
    const next = connect(s.port);
    await next.opened;
    next.ws.send(hello);
    expect(await next.nextMessage()).toMatchObject({ type: "bridge.hello" });
  });

  it("une connexion refusée (1013) par un client muet est coupée après un court délai", async () => {
    const scheduler = new FakeScheduler();
    const s = await start({ scheduler });
    await openPending(s.port, MAX_PENDING);
    const ninth = await rawConnect(s.port);
    await vi.waitFor(() => expect(scheduler.tasks.length).toBeGreaterThan(0), { interval: 5 });
    expect(Math.max(...scheduler.tasks.map((t) => t.delayMs))).toBeLessThanOrEqual(5_000);
    scheduler.runAll();
    await ninth.closed;
  });

  it("une connexion rejetée avant appairage libère sa place tout de suite et est coupée ensuite", async () => {
    const scheduler = new FakeScheduler();
    const s = await start({ scheduler });
    await openPending(s.port, MAX_PENDING - 1);
    const mute = await rawConnect(s.port);
    const rejected = new Promise<void>((resolve) => mute.socket.once("data", () => resolve()));
    mute.socket.write(maskedFrame(1, "pas un hello"));
    await rejected;

    // La place est libre bien que le client muet n'ait pas accusé la fermeture.
    const next = connect(s.port);
    await next.opened;
    next.ws.send(hello);
    expect(await next.nextMessage()).toMatchObject({ type: "bridge.hello" });

    scheduler.runAll();
    await mute.closed;
  });

  it("des messages reçus après un refus ne programment qu'une seule coupure", async () => {
    const scheduler = new FakeScheduler();
    const s = await start({ scheduler });
    const mute = await rawConnect(s.port);
    // Le client n'accuse pas la fermeture et continue d'envoyer des messages invalides.
    mute.socket.write(maskedFrame(1, "pas un hello"));
    mute.socket.write(maskedFrame(1, "encore"));
    mute.socket.write(maskedFrame(1, "et encore"));
    await vi.waitFor(() => expect(scheduler.tasks.length).toBeGreaterThan(0), { interval: 5 });
    await new Promise((r) => setTimeout(r, 50));
    expect(scheduler.tasks).toHaveLength(1);
    scheduler.runAll();
    await mute.closed;
  });

  it("les connexions refusées en 1013 ne consomment pas de place", async () => {
    const s = await start();
    const pending = await openPending(s.port, MAX_PENDING);
    for (let i = 0; i < 2; i++) {
      const refused = connect(s.port);
      await refused.opened.catch(() => undefined);
      expect(await refused.closed).toBe(1013);
    }
    const closed = pending[0]!.closed;
    pending[0]!.ws.close();
    await closed;

    const admitted = connect(s.port);
    await admitted.opened;
    admitted.ws.send(hello);
    expect(await admitted.nextMessage()).toMatchObject({ type: "bridge.hello" });
  });
});

describe("journal pendant la saturation", () => {
  it("journalise un seul message par minute", async () => {
    const lines: string[] = [];
    const logger: Logger = { info: (line) => lines.push(line), error: () => undefined };
    const clock = new FakeClock();
    const s = await start({ logger, clock });
    await openPending(s.port, MAX_PENDING);
    const refuse = async () => {
      const c = connect(s.port);
      await c.opened.catch(() => undefined);
      await c.closed;
    };
    const saturationLines = () => lines.filter((l) => /satur|1013|connexions/i.test(l));

    await refuse();
    await refuse();
    expect(saturationLines()).toHaveLength(1);

    clock.time += 61_000;
    await refuse();
    expect(saturationLines()).toHaveLength(2);
  });
});
