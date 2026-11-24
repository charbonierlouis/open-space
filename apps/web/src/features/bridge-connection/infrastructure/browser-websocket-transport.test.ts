import { PROTOCOL_VERSION } from "@open-space/shared/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import type { TransportHandlers } from "../application/ports";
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
  let handlers: TransportHandlers;
  let transport: BrowserWebSocketTransport;
  const socket = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;

  beforeEach(() => {
    FakeWebSocket.instances = [];
    log = [];
    signals = [];
    handlers = {
      onOpen: () => log.push("open"),
      onActivity: () => log.push("activity"),
      onSignal: (s) => signals.push(s),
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
      { type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: "tok" },
    ]);
  });

  it("traduit bridge.hello en signal et compte comme activité", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({
      data: JSON.stringify({
        type: "bridge.hello",
        protocolVersion: PROTOCOL_VERSION,
        bridgeVersion: "9.9.9",
      }),
    });
    expect(log).toEqual(["activity"]);
    expect(signals).toEqual([
      { type: "hello", protocolVersion: PROTOCOL_VERSION, bridgeVersion: "9.9.9" },
    ]);
  });

  it("un événement valide d'un autre contexte est une activité sans signal", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: JSON.stringify({ type: "agent.status" }) });
    expect(log).toEqual(["activity"]);
    expect(signals).toEqual([]);
  });

  it("ignore les messages illisibles ou inconnus", () => {
    transport.open("ws://x", handlers);
    socket().onmessage?.({ data: "{cassé" });
    socket().onmessage?.({ data: JSON.stringify({ type: "inconnu" }) });
    expect(log).toEqual([]);
    expect(signals).toEqual([]);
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
