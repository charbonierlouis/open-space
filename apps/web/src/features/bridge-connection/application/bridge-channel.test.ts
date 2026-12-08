import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { HEARTBEAT_TIMEOUT_MS } from "@open-space/shared/domain";
import { BridgeConnection } from "./bridge-connection";
import type { ChannelSignal } from "./bridge-channel";

const URL = "ws://bridge.test:4317";
const HELLO = {
  type: "hello",
  protocolVersion: PROTOCOL_VERSION,
  bridgeVersion: "1.0.0",
  launchMode: "cli",
} as const;
const SNAPSHOT = { type: "bridge.snapshot", capacity: 3, running: [], finished: [] };

describe("BridgeConnection.channel", () => {
  let transport: FakeBridgeTransport;
  let scheduler: ManualScheduler;
  let connection: BridgeConnection;
  let received: ChannelSignal[];

  beforeEach(() => {
    transport = new FakeBridgeTransport();
    scheduler = new ManualScheduler();
    connection = new BridgeConnection({
      transport,
      scheduler,
      clock: new FakeClock(),
      random: new FixedRandom(1),
    });
    received = [];
    connection.channel.subscribe((signal) => received.push(signal));
  });

  const connect = () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
  };

  it("ne délivre aucun message avant l'authentification", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receiveMessage(SNAPSHOT);
    expect(received).toEqual([]);
  });

  it("délivre le snapshot reçu juste après bridge.hello", () => {
    connect();
    transport.last.receiveMessage(SNAPSHOT);
    expect(received).toEqual([{ type: "message", message: SNAPSHOT }]);
  });

  it("ne délivre pas les messages d'une ancienne connexion", () => {
    connect();
    const old = transport.last;
    connection.start(URL, "tok");
    received.length = 0;
    old.receiveMessage(SNAPSHOT);
    expect(received).toEqual([]);
  });

  it("n'annonce pas la perte d'une connexion qui n'a jamais été établie", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.serverClose(1006);
    expect(received).toEqual([]);
  });

  it("annonce « unlinked » à la fermeture de la connexion établie", () => {
    connect();
    transport.last.serverClose(1006);
    expect(received).toEqual([{ type: "unlinked" }]);
  });

  it("annonce « unlinked » une seule fois quand la reconnexion échoue ensuite", () => {
    connect();
    transport.last.serverClose(1006);
    scheduler.advance(scheduler.pendingDelays[0]!);
    transport.last.serverClose(1006);
    expect(received).toEqual([{ type: "unlinked" }]);
  });

  it("annonce « unlinked » quand le chien de garde abandonne la connexion", () => {
    connect();
    scheduler.advance(HEARTBEAT_TIMEOUT_MS);
    expect(received).toEqual([{ type: "unlinked" }]);
  });

  it("annonce « unlinked » à l'arrêt volontaire", () => {
    connect();
    connection.stop();
    expect(received).toEqual([{ type: "unlinked" }]);
  });

  it("annonce « unlinked » quand la connexion est remplacée (nouvelle adresse)", () => {
    connect();
    connection.retarget("ws://autre:4317");
    expect(received).toEqual([{ type: "unlinked" }]);
  });

  it("délivre de nouveau les messages après la reconnexion", () => {
    connect();
    transport.last.serverClose(1006);
    scheduler.advance(scheduler.pendingDelays[0]!);
    transport.last.open();
    transport.last.receive(HELLO);
    transport.last.receiveMessage(SNAPSHOT);
    expect(received).toEqual([{ type: "unlinked" }, { type: "message", message: SNAPSHOT }]);
  });

  describe("abonné tardif : le dernier bridge.snapshot de la connexion courante lui est rejoué", () => {
    it("reçoit le snapshot déjà délivré, avant tout autre message", () => {
      connect();
      transport.last.receiveMessage(SNAPSHOT);
      const late: ChannelSignal[] = [];
      connection.channel.subscribe((signal) => late.push(signal));
      expect(late).toEqual([{ type: "message", message: SNAPSHOT, replayed: true }]);
    });

    it("le snapshot délivré en direct n'est pas marqué rejoué", () => {
      connect();
      transport.last.receiveMessage(SNAPSHOT);
      expect(received).toEqual([{ type: "message", message: SNAPSHOT }]);
    });

    it("ne rejoue que le dernier snapshot, pas les autres messages", () => {
      connect();
      transport.last.receiveMessage(SNAPSHOT);
      transport.last.receiveMessage({ type: "agent.status", agentId: "a" });
      const newer = { ...SNAPSHOT, capacity: 5 };
      transport.last.receiveMessage(newer);
      const late: ChannelSignal[] = [];
      connection.channel.subscribe((signal) => late.push(signal));
      expect(late).toEqual([{ type: "message", message: newer, replayed: true }]);
    });

    it("ne rejoue rien après la perte de la connexion ni avant tout snapshot", () => {
      const early: ChannelSignal[] = [];
      connection.channel.subscribe((signal) => early.push(signal));
      expect(early).toEqual([]);
      connect();
      transport.last.receiveMessage(SNAPSHOT);
      transport.last.serverClose(1006);
      const late: ChannelSignal[] = [];
      connection.channel.subscribe((signal) => late.push(signal));
      expect(late).toEqual([]);
    });

    it("les abonnés présents ne reçoivent pas le snapshot deux fois", () => {
      connect();
      transport.last.receiveMessage(SNAPSHOT);
      expect(received).toEqual([{ type: "message", message: SNAPSHOT }]);
    });
  });

  it("le désabonnement arrête la livraison", () => {
    const other: ChannelSignal[] = [];
    const off = connection.channel.subscribe((s) => other.push(s));
    off();
    connect();
    transport.last.receiveMessage(SNAPSHOT);
    expect(other).toEqual([]);
  });

  describe("post", () => {
    it("refuse hors connexion", () => {
      expect(connection.channel.post({ type: "agent.interrupt", agentId: "a1" })).toBe(false);
      connection.start(URL, "tok");
      transport.last.open();
      expect(connection.channel.post({ type: "agent.interrupt", agentId: "a1" })).toBe(false);
      expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok" }]);
    });

    it("envoie le message tel quel une fois authentifié", () => {
      connect();
      const message = { type: "agent.interrupt", agentId: "a1" };
      expect(connection.channel.post(message)).toBe(true);
      expect(transport.last.sent.at(-1)).toEqual({ type: "Forward", message });
    });

    it("refuse app.hello : l'authentification reste l'affaire de la connexion", () => {
      connect();
      const before = transport.last.sent.length;
      expect(connection.channel.post({ type: "app.hello", token: "volé" })).toBe(false);
      expect(transport.last.sent).toHaveLength(before);
    });

    it("refuse app.pair : l'appairage reste l'affaire de la connexion", () => {
      connect();
      const before = transport.last.sent.length;
      expect(connection.channel.post({ type: "app.pair", code: "K7M4QX" })).toBe(false);
      expect(transport.last.sent).toHaveLength(before);
    });
  });
});
