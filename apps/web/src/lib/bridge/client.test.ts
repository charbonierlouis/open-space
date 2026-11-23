import { HEARTBEAT_TIMEOUT_MS, PROTOCOL_VERSION } from "@open-space/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeBackoff,
  createBridgeClient,
  parseBridgeEvent,
  type BridgeClient,
  type BridgeState,
  type WebSocketLike,
} from "./client";

class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: string[] = [];
  closed = false;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.({});
  }
  receive(event: object) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
  serverClose(code: number) {
    this.onclose?.({ code });
  }
}

const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1]!;
const HELLO = { type: "bridge.hello", protocolVersion: PROTOCOL_VERSION, bridgeVersion: "9.9.9" };

describe("client de bridge", () => {
  let states: BridgeState[];
  let events: unknown[];
  let client: BridgeClient;

  const current = () => states[states.length - 1]!;

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    states = [];
    events = [];
    client = createBridgeClient({
      url: "ws://localhost:4317",
      token: "tok",
      onState: (s) => states.push(s),
      onEvent: (e) => events.push(e),
      WebSocketImpl: FakeWebSocket,
      random: () => 1,
      now: () => 123456,
    });
  });

  afterEach(() => {
    client.close();
    vi.useRealTimers();
  });

  it("passe en connecting puis envoie app.hello à l'ouverture", () => {
    client.connect();
    expect(current().status).toBe("connecting");
    expect(last().url).toBe("ws://localhost:4317");
    last().open();
    expect(last().sent.map((m) => JSON.parse(m))).toEqual([
      { type: "app.hello", protocolVersion: PROTOCOL_VERSION, token: "tok" },
    ]);
  });

  it("bridge.hello -> connected avec la version du bridge", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    expect(current()).toMatchObject({ status: "connected", bridgeVersion: "9.9.9", attempt: 0 });
    expect(events).toContainEqual(HELLO);
  });

  it("bridge.heartbeat met à jour lastHeartbeat et relaie l'événement", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    last().receive({ type: "bridge.heartbeat", timestamp: 1 });
    expect(current().lastHeartbeat).toBe(123456);
    expect(events).toHaveLength(2);
  });

  it("ignore les messages illisibles ou inconnus", () => {
    client.connect();
    last().open();
    last().onmessage?.({ data: "{cassé" });
    last().receive({ type: "inconnu" });
    expect(events).toEqual([]);
  });

  it("close 4001 -> rejected, sans reconnexion", () => {
    client.connect();
    last().open();
    last().receive({ type: "bridge.rejected", reason: "invalid_token", protocolVersion: 1 });
    last().serverClose(4001);
    expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_token" });
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("close 4002 -> rejected protocol_mismatch, sans reconnexion", () => {
    client.connect();
    last().open();
    last().serverClose(4002);
    expect(current()).toMatchObject({ status: "rejected", rejection: "protocol_mismatch" });
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("close 4003/4004 -> reconnexion automatique", () => {
    client.connect();
    last().open();
    last().serverClose(4004);
    expect(current().status).toBe("disconnected");
    vi.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("close 1006 -> disconnected puis reconnexion après le backoff", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    last().serverClose(1006);
    expect(current()).toMatchObject({ status: "disconnected", lastCloseCode: 1006, attempt: 1 });
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(current().status).toBe("connecting");
    // Deuxième échec : le délai double (random = 1 -> 100 %).
    last().serverClose(1006);
    vi.advanceTimersByTime(1_999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it("une déconnexion efface la version et le dernier battement", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    last().receive({ type: "bridge.heartbeat", timestamp: 1 });
    expect(current().lastHeartbeat).toBe(123456);
    last().serverClose(1006);
    expect(current().status).toBe("disconnected");
    expect(current().lastHeartbeat).toBeNull();
    expect(current().bridgeVersion).toBeNull();
  });

  it("bridge.rejected invalid_token suivi d'un close 1006 -> rejected, sans reconnexion", () => {
    client.connect();
    last().open();
    last().receive({ type: "bridge.rejected", reason: "invalid_token", protocolVersion: 1 });
    last().serverClose(1006);
    expect(current().status).toBe("rejected");
    expect(current().rejection).toBe("invalid_token");
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("un refus handshake_timeout ne rend pas la reconnexion suivante fatale", () => {
    client.connect();
    last().open();
    last().receive({ type: "bridge.rejected", reason: "handshake_timeout", protocolVersion: 1 });
    last().serverClose(4003);
    expect(current().status).toBe("disconnected");
    vi.advanceTimersByTime(1_000);
    expect(current().status).toBe("connecting");
    expect(current().rejection).toBeNull();
    last().serverClose(1006);
    expect(current().status).toBe("disconnected");
  });

  it("une reconnexion réussie remet le compteur de tentatives à zéro", () => {
    client.connect();
    last().serverClose(1006);
    vi.advanceTimersByTime(1_000);
    last().open();
    last().receive(HELLO);
    expect(current()).toMatchObject({ status: "connected", attempt: 0 });
  });

  it("watchdog : sans message pendant HEARTBEAT_TIMEOUT_MS, ferme et se reconnecte", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    const first = last();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(current().status).toBe("connected");
    vi.advanceTimersByTime(1);
    expect(first.closed).toBe(true);
    expect(current().status).toBe("disconnected");
    vi.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("un message reçu réarme le watchdog", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    last().receive({ type: "bridge.heartbeat", timestamp: 1 });
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(current().status).toBe("connected");
  });

  it("send n'envoie que lorsque la session est connectée", () => {
    const command = { type: "agent.interrupt", agentId: "a" } as const;
    client.connect();
    last().open();
    expect(client.send(command)).toBe(false);
    last().receive(HELLO);
    expect(client.send(command)).toBe(true);
    expect(JSON.parse(last().sent[last().sent.length - 1]!)).toEqual(command);
  });

  it("close() arrête tout : socket fermée, plus de reconnexion, état initial", () => {
    client.connect();
    last().open();
    last().receive(HELLO);
    const ws = last();
    client.close();
    expect(ws.closed).toBe(true);
    expect(current()).toMatchObject({ status: "idle", bridgeVersion: null });
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("close() pendant un backoff annule la reconnexion", () => {
    client.connect();
    last().serverClose(1006);
    client.close();
    vi.advanceTimersByTime(10 * 60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("connect() après un refus repart de zéro", () => {
    client.connect();
    last().serverClose(4001);
    client.connect();
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(current().status).toBe("connecting");
    expect(current().rejection).toBeNull();
  });

  it("ignore les événements d'une ancienne socket après reconnexion", () => {
    client.connect();
    const old = last();
    client.connect();
    old.serverClose(4001);
    expect(current().status).toBe("connecting");
  });
});

describe("parseBridgeEvent", () => {
  it("accepte un événement connu", () => {
    expect(parseBridgeEvent('{"type":"bridge.heartbeat","timestamp":1}')).toEqual({
      type: "bridge.heartbeat",
      timestamp: 1,
    });
  });

  it.each(["{cassé", "null", "42", '"x"', '{"type":"inconnu"}', "{}", '{"type":3}'])(
    "rejette %s",
    (raw) => {
      expect(parseBridgeEvent(raw)).toBeNull();
    },
  );

  it("rejette une donnée non textuelle", () => {
    expect(parseBridgeEvent(new ArrayBuffer(2))).toBeNull();
    expect(parseBridgeEvent(undefined)).toBeNull();
  });

  it("rejette une commande de l'app (mauvais sens)", () => {
    expect(parseBridgeEvent('{"type":"app.hello"}')).toBeNull();
  });
});

describe("computeBackoff", () => {
  it("croît exponentiellement (sans jitter à random=1)", () => {
    expect([0, 1, 2, 3].map((n) => computeBackoff(n, 1_000, 30_000, () => 1))).toEqual([
      1_000, 2_000, 4_000, 8_000,
    ]);
  });

  it("est plafonné", () => {
    expect(computeBackoff(50, 1_000, 30_000, () => 1)).toBe(30_000);
    expect(computeBackoff(1_000, 1_000, 30_000, () => 1)).toBe(30_000);
  });

  it("jitter borné entre 50 % et 100 % du délai", () => {
    expect(computeBackoff(2, 1_000, 30_000, () => 0)).toBe(2_000);
    expect(computeBackoff(2, 1_000, 30_000, () => 0.999999)).toBeLessThanOrEqual(4_000);
    for (let i = 0; i <= 20; i++) {
      const value = computeBackoff(3, 1_000, 30_000, () => i / 20);
      expect(value).toBeGreaterThanOrEqual(4_000);
      expect(value).toBeLessThanOrEqual(8_000);
    }
  });

  it("tolère une tentative négative", () => {
    expect(computeBackoff(-3, 1_000, 30_000, () => 1)).toBe(1_000);
  });
});
