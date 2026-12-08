import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import type { TransportHandlers } from "../application/ports";
import type { InboundBridgeMessage } from "../domain/bridge-message";
import type { ConnectionSignal } from "../domain/signals";
import {
  BrowserWebSocketTransport,
  type WebSocketFactory,
  type WebSocketLike,
} from "./browser-websocket-transport";

class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  closedWith: { code?: number } | null = null;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number) {
    this.closedWith = { code };
  }
}

describe("BrowserWebSocketTransport", () => {
  let log: string[];
  let signals: ConnectionSignal[];
  let messages: InboundBridgeMessage[];
  let handlers: TransportHandlers;
  let transport: BrowserWebSocketTransport;
  const socket = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

  beforeEach(() => {
    FakeWebSocket.instances = [];
    log = [];
    signals = [];
    messages = [];
    handlers = {
      onOpen: () => log.push("open"),
      onActivity: () => log.push("activity"),
      onSignal: (s) => signals.push(s),
      onMessage: (m) => messages.push(m),
      onClose: (code) => log.push(`close:${code}`),
    };
    transport = new BrowserWebSocketTransport(FakeWebSocket as WebSocketFactory);
  });

  it("ouvre une socket sur l'URL donnée", () => {
    transport.open("ws://127.0.0.1:4317", handlers);
    expect(socket().url).toBe("ws://127.0.0.1:4317");
  });

  it("signale l'ouverture", () => {
    transport.open("ws://x", handlers);
    socket().onopen?.({});
    expect(log).toEqual(["open"]);
  });

  it("envoie la commande traduite en JSON app.hello", () => {
    transport.open("ws://x", handlers).send({ type: "Authenticate", token: "tok" });
    expect(socket().sent.map((m) => JSON.parse(m))).toEqual([
      {
        type: "app.hello",
        protocolVersion: MIN_PROTOCOL_VERSION,
        maxProtocolVersion: PROTOCOL_VERSION,
        token: "tok",
      },
    ]);
  });

  it("envoie Pair en JSON app.pair", () => {
    transport.open("ws://x", handlers).send({ type: "Pair", code: "K7M4QX" });
    expect(socket().sent.map((m) => JSON.parse(m))).toEqual([
      {
        type: "app.pair",
        protocolVersion: MIN_PROTOCOL_VERSION,
        maxProtocolVersion: PROTOCOL_VERSION,
        code: "K7M4QX",
      },
    ]);
  });

  it("traduit bridge.paired en signal paired", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: JSON.stringify({ type: "bridge.paired", token: "tok" }) });
    expect(signals).toEqual([{ type: "paired", token: "tok" }]);
    expect(messages).toEqual([]);
  });

  it("un bridge.paired invalide est écarté : ni signal, ni transmis aux autres contextes", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: JSON.stringify({ type: "bridge.paired", token: "" }) });
    socket().onmessage?.({ data: JSON.stringify({ type: "bridge.paired", token: 12 }) });
    expect(signals).toEqual([]);
    expect(messages).toEqual([]);
  });

  it("traduit bridge.hello en signal et compte comme activité", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({
      data: JSON.stringify({
        type: "bridge.hello",
        protocolVersion: PROTOCOL_VERSION,
        bridgeVersion: "9.9.9",
        launchMode: "cli",
      }),
    });
    expect(log).toEqual(["activity"]);
    expect(signals).toEqual([
      {
        type: "hello",
        protocolVersion: PROTOCOL_VERSION,
        bridgeVersion: "9.9.9",
        launchMode: "cli",
      },
    ]);
  });

  it("un événement valide d'un autre contexte est une activité sans signal", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: JSON.stringify({ type: "agent.status" }) });
    expect(log).toEqual(["activity"]);
    expect(signals).toEqual([]);
  });

  it("transmet tel quel (sans l'interpréter) un événement d'un autre contexte", () => {
    transport.open("ws://x", handlers);
    const snapshot = { type: "bridge.snapshot", capacity: 2, running: [], finished: [] };
    socket().onmessage?.({ data: JSON.stringify(snapshot) });
    expect(messages).toEqual([snapshot]);
  });

  it("ne transmet pas comme message les signaux de connexion (poignée de main, battement)", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({
      data: JSON.stringify({ type: "bridge.heartbeat", timestamp: 1 }),
    });
    socket().onmessage?.({
      data: JSON.stringify({ type: "bridge.hello", protocolVersion: 1, bridgeVersion: "1" }),
    });
    expect(messages).toEqual([]);
  });

  it("n'écarte pas un événement valide dont le contenu est incohérent (le contenu n'est pas interprété ici)", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: JSON.stringify({ type: "agent.status", agentId: 12 }) });
    expect(messages).toEqual([{ type: "agent.status", agentId: 12 }]);
  });

  it("envoie telle quelle en JSON une commande transmise (Forward)", () => {
    const handle = transport.open("ws://x", handlers);
    handle.send({ type: "Forward", message: { type: "agent.interrupt", agentId: "a1" } });
    expect(socket().sent.map((m) => JSON.parse(m))).toEqual([
      { type: "agent.interrupt", agentId: "a1" },
    ]);
  });

  it("ignore les messages illisibles ou inconnus", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: "{cassé" });
    socket().onmessage?.({ data: JSON.stringify({ type: "inconnu" }) });
    expect(log).toEqual([]);
    expect(signals).toEqual([]);
    expect(messages).toEqual([]);
  });

  it("relaie le code de fermeture", () => {
    transport.open("ws://x", handlers);
    socket().onclose?.({ code: 4001 });
    expect(log).toEqual(["close:4001"]);
  });

  it("ignore les erreurs (la fermeture suit toujours)", () => {
    transport.open("ws://x", handlers);
    expect(() => socket().onerror?.({})).not.toThrow();
    expect(log).toEqual([]);
  });

  it("close() ferme avec le code donné et détache les callbacks", () => {
    const handle = transport.open("ws://x", handlers);
    const ws = socket();
    handle.close(1000);
    expect(ws.closedWith).toEqual({ code: 1000 });
    expect(ws.onopen).toBeNull();
    expect(ws.onmessage).toBeNull();
    expect(ws.onclose).toBeNull();
    expect(ws.onerror).toBeNull();
  });

  it("close() ne lève pas si la socket est déjà fermée", () => {
    const handle = transport.open("ws://x", handlers);
    socket().close = () => {
      throw new Error("déjà fermée");
    };
    expect(() => handle.close()).not.toThrow();
  });

  it("utilise le WebSocket global à l'ouverture, pas à la construction", () => {
    const original = globalThis.WebSocket;
    try {
      globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
      new BrowserWebSocketTransport().open("ws://global", handlers);
      expect(socket().url).toBe("ws://global");
    } finally {
      globalThis.WebSocket = original;
    }
  });
});
