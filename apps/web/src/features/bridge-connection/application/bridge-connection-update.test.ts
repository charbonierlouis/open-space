import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import type { BridgeState } from "../domain/connection-state";
import type { ConnectionSignal } from "../domain/signals";
import { BridgeConnection } from "./bridge-connection";

const URL = "ws://bridge.test:4317";
const MAINTENANCE: ConnectionSignal = {
  type: "rejected",
  reason: "protocol_mismatch",
  protocolVersion: 11,
  minProtocolVersion: 10,
  outdated: "bridge",
  launchMode: "desktop",
  maintenance: true,
};
const hello = (protocolVersion: number, bridgeVersion = "1.0.0"): ConnectionSignal => ({
  type: "hello",
  protocolVersion,
  bridgeVersion,
  launchMode: "desktop",
});

describe("BridgeConnection : mise à jour forcée (#155)", () => {
  let transport: FakeBridgeTransport;
  let scheduler: ManualScheduler;
  let states: BridgeState[];
  let connection: BridgeConnection;
  const current = () => states[states.length - 1]!;

  const build = (minBridgeVersion?: string) => {
    transport = new FakeBridgeTransport();
    scheduler = new ManualScheduler();
    states = [];
    connection = new BridgeConnection({
      transport,
      scheduler,
      clock: new FakeClock(1),
      random: new FixedRandom(1),
      minBridgeVersion,
    });
    connection.subscribe((s) => states.push(s));
  };

  beforeEach(() => build());

  const openMaintenance = () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(MAINTENANCE);
  };

  it("session de maintenance : la connexion reste ouverte", () => {
    openMaintenance();
    expect(current()).toMatchObject({ status: "update_required", maintenance: true });
    expect(transport.last.closed).toBe(false);
  });

  it("session de maintenance : toute commande est refusée sauf bridge.update", () => {
    openMaintenance();
    expect(connection.channel.post({ type: "task.assign", taskId: "t" })).toBe(false);
    expect(connection.channel.post({ type: "claude.check" })).toBe(false);
    expect(connection.send({ type: "Forward", message: { type: "projects.list" } })).toBe(false);
    expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok" }]);
    expect(connection.channel.post({ type: "bridge.update", requestId: "r1" })).toBe(true);
    expect(transport.last.sent.at(-1)).toEqual({
      type: "Forward",
      message: { type: "bridge.update", requestId: "r1" },
    });
  });

  it("requestUpdate envoie bridge.update et passe en attente de réponse", () => {
    openMaintenance();
    expect(connection.requestUpdate("r1", false)).toBe(true);
    expect(transport.last.sent.at(-1)).toEqual({
      type: "Forward",
      message: { type: "bridge.update", requestId: "r1", force: false },
    });
    expect(current().update).toEqual({ phase: "requesting", requestId: "r1" });
  });

  it("requestUpdate force : envoie force: true", () => {
    openMaintenance();
    connection.requestUpdate("r1", true);
    expect(transport.last.sent.at(-1)).toEqual({
      type: "Forward",
      message: { type: "bridge.update", requestId: "r1", force: true },
    });
  });

  it("busy puis confirmation : la demande est renvoyée avec force", () => {
    openMaintenance();
    connection.requestUpdate("r1", false);
    transport.last.receive({
      type: "update_status",
      requestId: "r1",
      state: "busy",
      runningAgents: 2,
    });
    expect(current().update).toEqual({ phase: "busy", requestId: "r1", runningAgents: 2 });
    connection.requestUpdate("r2", true);
    expect(current().update).toEqual({ phase: "requesting", requestId: "r2" });
  });

  it("installing puis fermeture : la reconnexion automatique relie sans action", () => {
    openMaintenance();
    connection.requestUpdate("r1", false);
    transport.last.receive({
      type: "update_status",
      requestId: "r1",
      state: "installing",
      version: "1.2.0",
    });
    transport.last.serverClose(1000);
    expect(current().status).toBe("disconnected");
    expect(current().update.phase).toBe("installing");
    scheduler.advance(scheduler.pendingDelays[0]!);
    expect(transport.connections).toHaveLength(2);
    transport.last.open();
    transport.last.receive(hello(13, "1.2.0"));
    expect(current()).toMatchObject({ status: "connected", update: { phase: "idle" } });
  });

  it("refus sans maintenance : connexion fermée, mise à jour requise, aucune commande", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive({ ...MAINTENANCE, maintenance: undefined } as ConnectionSignal);
    expect(current()).toMatchObject({ status: "update_required", maintenance: false });
    expect(transport.last.closed).toBe(true);
    expect(connection.requestUpdate("r1", false)).toBe(false);
  });

  it("bridge sous le minimum imposé : connexion gardée, commandes bloquées sauf bridge.update", () => {
    build("2.0.0");
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(hello(13, "1.0.0"));
    expect(current()).toMatchObject({ status: "update_required", updateCause: "security_minimum" });
    expect(connection.channel.post({ type: "task.assign" })).toBe(false);
    expect(connection.channel.post({ type: "bridge.update", requestId: "r1" })).toBe(true);
  });

  it("bridge sous le minimum mais protocole négocié 12 : même bridge.update est refusé", () => {
    build("2.0.0");
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(hello(12, "1.0.0"));
    expect(connection.requestUpdate("r1", false)).toBe(false);
    expect(connection.channel.post({ type: "bridge.update", requestId: "r1" })).toBe(false);
  });

  it("aucun message du bridge n'atteint les autres contextes pendant la maintenance", () => {
    openMaintenance();
    const received: unknown[] = [];
    connection.channel.subscribe((s) => received.push(s));
    transport.last.receiveOtherEvent();
    expect(received).toEqual([]);
  });

  it("relié normalement au-dessus du minimum : bridge.update n'est pas permis", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(hello(13));
    expect(connection.requestUpdate("r1", false)).toBe(false);
  });
});
