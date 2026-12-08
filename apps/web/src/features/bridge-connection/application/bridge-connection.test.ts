import { HEARTBEAT_TIMEOUT_MS, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { OPEN_TIMEOUT_MS, type BridgeState } from "../domain/connection-state";
import type { ConnectionSignal } from "../domain/signals";
import { BridgeConnection } from "./bridge-connection";

const URL = "ws://bridge.test:4317";
const HELLO: ConnectionSignal = {
  type: "hello",
  protocolVersion: PROTOCOL_VERSION,
  bridgeVersion: "9.9.9",
};
const HEARTBEAT: ConnectionSignal = { type: "heartbeat" };
const rejected = (reason: "invalid_token" | "handshake_timeout"): ConnectionSignal => ({
  type: "rejected",
  reason,
  protocolVersion: 1,
});

describe("BridgeConnection", () => {
  let transport: FakeBridgeTransport;
  let scheduler: ManualScheduler;
  let clock: FakeClock;
  let states: BridgeState[];
  let connection: BridgeConnection;

  const current = () => states[states.length - 1]!;

  beforeEach(() => {
    transport = new FakeBridgeTransport();
    scheduler = new ManualScheduler();
    clock = new FakeClock(123_456);
    states = [];
    connection = new BridgeConnection({
      transport,
      scheduler,
      clock,
      random: new FixedRandom(1),
    });
    connection.subscribe((s) => states.push(s));
  });

  it("passe en connecting puis envoie l'authentification à l'ouverture", () => {
    connection.start(URL, "tok");
    expect(current().status).toBe("connecting");
    expect(transport.last.url).toBe(URL);
    transport.last.open();
    expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok" }]);
  });

  it("programme une reconnexion si le transport ferme de façon synchrone pendant open()", () => {
    transport.duringOpen = (c) => c.serverClose(1006);
    connection.start(URL, "tok");
    expect(current().status).toBe("disconnected");
    expect(scheduler.pendingDelays).toHaveLength(1);
    transport.duringOpen = null;
    scheduler.advance(scheduler.pendingDelays[0]!);
    expect(transport.connections).toHaveLength(2);
    expect(current().status).toBe("connecting");
  });

  it("ne programme qu'une reconnexion si open() ferme puis lève", () => {
    transport.duringOpen = (c) => {
      c.serverClose(1006);
      throw new Error("échec tardif");
    };
    connection.start(URL, "tok");
    expect(scheduler.pendingDelays).toHaveLength(1);
  });

  it("envoie l'authentification si le transport s'ouvre de façon synchrone pendant open()", () => {
    transport.duringOpen = (c) => c.open();
    connection.start(URL, "tok");
    expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok" }]);
  });

  it("hello -> connected avec la version du bridge", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    expect(current()).toMatchObject({ status: "connected", bridgeVersion: "9.9.9", attempt: 0 });
  });

  it("le battement enregistre l'instant donné par l'horloge", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    transport.last.receive(HEARTBEAT);
    expect(current().lastHeartbeat).toBe(123_456);
  });

  it("un message qui n'est pas un signal de connexion réarme quand même le chien de garde", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    scheduler.advance(HEARTBEAT_TIMEOUT_MS - 1);
    transport.last.receiveOtherEvent();
    scheduler.advance(HEARTBEAT_TIMEOUT_MS - 1);
    expect(current().status).toBe("connected");
  });

  it("fermeture 4001 -> rejected, sans reconnexion", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(rejected("invalid_token"));
    transport.last.serverClose(4001);
    expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_token" });
    scheduler.advance(10 * 60_000);
    expect(transport.connections).toHaveLength(1);
  });

  it("fermeture 4002 -> rejected protocol_mismatch, sans reconnexion", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.serverClose(4002);
    expect(current()).toMatchObject({ status: "rejected", rejection: "protocol_mismatch" });
    scheduler.advance(10 * 60_000);
    expect(transport.connections).toHaveLength(1);
  });

  it("bridge.rejected invalid_token suivi d'une fermeture 1006 -> rejected, sans reconnexion", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(rejected("invalid_token"));
    transport.last.serverClose(1006);
    expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_token" });
    scheduler.advance(10 * 60_000);
    expect(transport.connections).toHaveLength(1);
  });

  it("un refus fatal ne consomme pas l'aléa du backoff", () => {
    let draws = 0;
    connection = new BridgeConnection({
      transport,
      scheduler,
      clock,
      random: {
        next: () => {
          draws += 1;
          return 1;
        },
      },
    });
    connection.subscribe((s) => states.push(s));
    connection.start(URL, "tok");
    transport.last.serverClose(4001);
    expect(current().status).toBe("rejected");
    expect(draws).toBe(0);
  });

  it("fermeture 4004 -> reconnexion automatique après 1 s", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.serverClose(4004);
    expect(current().status).toBe("disconnected");
    scheduler.advance(1_000);
    expect(transport.connections).toHaveLength(2);
  });

  it("fermeture 1006 -> disconnected puis reconnexion après le backoff qui double", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    transport.last.serverClose(1006);
    expect(current()).toMatchObject({ status: "disconnected", lastCloseCode: 1006, attempt: 1 });
    scheduler.advance(999);
    expect(transport.connections).toHaveLength(1);
    scheduler.advance(1);
    expect(transport.connections).toHaveLength(2);
    expect(current().status).toBe("connecting");
    transport.last.serverClose(1006);
    scheduler.advance(1_999);
    expect(transport.connections).toHaveLength(2);
    scheduler.advance(1);
    expect(transport.connections).toHaveLength(3);
  });

  it("applique le jitter fourni par l'aléa injecté", () => {
    connection = new BridgeConnection({
      transport,
      scheduler,
      clock,
      random: new FixedRandom(0),
    });
    connection.start(URL, "tok");
    transport.last.serverClose(1006);
    expect(scheduler.pendingDelays).toEqual([500]);
  });

  it("une déconnexion efface la version et le dernier battement", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    transport.last.receive(HEARTBEAT);
    transport.last.serverClose(1006);
    expect(current()).toMatchObject({
      status: "disconnected",
      lastHeartbeat: null,
      bridgeVersion: null,
    });
  });

  it("un refus handshake_timeout ne rend pas la reconnexion suivante fatale", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(rejected("handshake_timeout"));
    transport.last.serverClose(4003);
    expect(current().status).toBe("disconnected");
    scheduler.advance(1_000);
    expect(current()).toMatchObject({ status: "connecting", rejection: null });
    transport.last.serverClose(1006);
    expect(current().status).toBe("disconnected");
  });

  it("une reconnexion réussie remet le compteur de tentatives à zéro", () => {
    connection.start(URL, "tok");
    transport.last.serverClose(1006);
    scheduler.advance(1_000);
    transport.last.open();
    transport.last.receive(HELLO);
    expect(current()).toMatchObject({ status: "connected", attempt: 0 });
  });

  it("chien de garde : sans message pendant HEARTBEAT_TIMEOUT_MS, ferme et se reconnecte", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    const first = transport.last;
    scheduler.advance(HEARTBEAT_TIMEOUT_MS - 1);
    expect(current().status).toBe("connected");
    scheduler.advance(1);
    expect(first.closed).toBe(true);
    expect(first.closeCode).toBeUndefined();
    expect(current().status).toBe("disconnected");
    scheduler.advance(1_000);
    expect(transport.connections).toHaveLength(2);
  });

  it("un message reçu réarme le chien de garde", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    scheduler.advance(HEARTBEAT_TIMEOUT_MS - 1);
    transport.last.receive(HEARTBEAT);
    scheduler.advance(HEARTBEAT_TIMEOUT_MS - 1);
    expect(current().status).toBe("connected");
  });

  it("une ouverture qui échoue programme une reconnexion", () => {
    transport.failOpen = true;
    connection.start(URL, "tok");
    expect(current()).toMatchObject({ status: "disconnected", attempt: 1 });
    expect(scheduler.pendingDelays).toHaveLength(1);
    transport.failOpen = false;
    scheduler.advance(scheduler.pendingDelays[0]!);
    expect(transport.connections).toHaveLength(1);
    expect(current().status).toBe("connecting");
  });

  it("des ouvertures qui échouent toujours n'entretiennent qu'une seule chaîne de reconnexion, arrêtable par stop()", () => {
    transport.failOpen = true;
    connection.start(URL, "tok");
    // Au-delà de OPEN_TIMEOUT_MS de backoff, un délai d'ouverture orphelin se déclencherait.
    while (current().attempt < 6) {
      expect(scheduler.pendingDelays).toHaveLength(1);
      scheduler.advance(scheduler.pendingDelays[0]!);
    }
    expect(scheduler.pendingDelays).toHaveLength(1);
    connection.stop();
    expect(scheduler.pendingDelays).toHaveLength(0);
    scheduler.advance(10 * 60_000);
    expect(current().status).toBe("idle");
  });

  it("un abonné qui appelle stop() à la réception de « disconnected » : l'état reste idle, aucune reconnexion", () => {
    connection.subscribe((state) => {
      if (state.status === "disconnected") connection.stop();
    });
    connection.start(URL, "tok");
    transport.last.serverClose(1006);
    expect(current().status).toBe("idle");
    expect(scheduler.pendingDelays).toEqual([]);
    scheduler.advance(120_000);
    expect(transport.connections).toHaveLength(1);
    expect(current().status).toBe("idle");
  });

  it("ne fait pas de bruit si la fermeture du transport lève", () => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(HELLO);
    transport.last.close = () => {
      throw new Error("déjà fermée");
    };
    scheduler.advance(HEARTBEAT_TIMEOUT_MS);
    expect(current().status).toBe("disconnected");
    connection.stop();
    expect(current().status).toBe("idle");
  });

  describe("refus fatal sans fermeture par le bridge", () => {
    const fatal = (reason: "invalid_token" | "protocol_mismatch") =>
      ({ type: "rejected", reason, protocolVersion: 1, outdated: "app" }) as const;

    it.each(["invalid_token", "protocol_mismatch"] as const)(
      "bridge.rejected %s : rejected tout de suite, socket fermée, aucune minuterie, une seule connexion",
      (reason) => {
        connection.start(URL, "tok");
        transport.last.open();
        const first = transport.last;
        first.receive(fatal(reason));
        expect(current()).toMatchObject({ status: "rejected", rejection: reason });
        expect(first.closed).toBe(true);
        expect(scheduler.pendingDelays).toHaveLength(0);
        scheduler.advance(10 * 60_000);
        expect(transport.connections).toHaveLength(1);
      },
    );

    it("des messages reçus après le refus fatal sont ignorés : rejected, même après 10 min", () => {
      connection.start(URL, "tok");
      transport.last.open();
      const first = transport.last;
      first.receive(fatal("invalid_token"));
      first.receive(HEARTBEAT);
      first.receive(HELLO);
      first.receiveOtherEvent();
      expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_token" });
      expect(scheduler.pendingDelays).toHaveLength(0);
      scheduler.advance(10 * 60_000);
      expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_token" });
      expect(transport.connections).toHaveLength(1);
    });

    it("fermeture tardive de la socket après le refus : sans effet", () => {
      connection.start(URL, "tok");
      transport.last.open();
      const first = transport.last;
      first.receive(fatal("invalid_token"));
      const count = states.length;
      first.serverClose(4001);
      scheduler.advance(10 * 60_000);
      expect(states).toHaveLength(count);
      expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_token" });
      expect(transport.connections).toHaveLength(1);
    });

    it("un refus fatal ne consomme pas l'aléa du backoff", () => {
      const draws: number[] = [];
      const c = new BridgeConnection({
        transport,
        scheduler,
        clock,
        random: { next: () => (draws.push(1), 1) },
      });
      c.start(URL, "tok");
      transport.last.open();
      transport.last.receive(fatal("invalid_token"));
      scheduler.advance(HEARTBEAT_TIMEOUT_MS);
      expect(draws).toHaveLength(0);
    });
  });

  describe("connexion bloquée en ouverture", () => {
    it("abandonne la tentative au-delà de OPEN_TIMEOUT_MS et programme une reconnexion", () => {
      connection.start(URL, "tok");
      const stuck = transport.last;
      scheduler.advance(OPEN_TIMEOUT_MS - 1);
      expect(current().status).toBe("connecting");
      expect(stuck.closed).toBe(false);
      scheduler.advance(1);
      expect(stuck.closed).toBe(true);
      expect(current()).toMatchObject({
        status: "disconnected",
        attempt: 1,
        rejection: null,
      });
      scheduler.advance(scheduler.pendingDelays[0]!);
      expect(transport.connections).toHaveLength(2);
      expect(current().status).toBe("connecting");
    });

    it("ignore les événements tardifs (open, message, close) de la socket abandonnée", () => {
      connection.start(URL, "tok");
      const stuck = transport.last;
      scheduler.advance(OPEN_TIMEOUT_MS);
      stuck.open();
      stuck.receive(HELLO);
      stuck.serverClose(4001);
      expect(stuck.sent).toEqual([]);
      expect(current()).toMatchObject({ status: "disconnected", attempt: 1 });
      expect(scheduler.pendingDelays).toHaveLength(1);
    });

    it("le délai d'ouverture est annulé une fois la socket ouverte", () => {
      connection.start(URL, "tok");
      transport.last.open();
      transport.last.receive(HELLO);
      scheduler.advance(OPEN_TIMEOUT_MS + 1);
      expect(current().status).toBe("connected");
    });

    it("le délai d'ouverture est annulé par stop()", () => {
      connection.start(URL, "tok");
      connection.stop();
      expect(transport.last.closed).toBe(true);
      expect(current().status).toBe("idle");
      scheduler.advance(OPEN_TIMEOUT_MS * 10);
      expect(transport.connections).toHaveLength(1);
      expect(scheduler.pendingDelays).toHaveLength(0);
    });

    it("des tentatives bloquées successives suivent le backoff", () => {
      connection.start(URL, "tok");
      scheduler.advance(OPEN_TIMEOUT_MS);
      scheduler.advance(1_000);
      scheduler.advance(OPEN_TIMEOUT_MS);
      expect(current()).toMatchObject({ status: "disconnected", attempt: 2 });
      expect(scheduler.pendingDelays).toEqual([2_000]);
    });
  });

  describe("send", () => {
    it("n'envoie que lorsque la session est connectée", () => {
      const command = { type: "Authenticate", token: "autre" } as const;
      connection.start(URL, "tok");
      transport.last.open();
      expect(connection.send(command)).toBe(false);
      transport.last.receive(HELLO);
      expect(connection.send(command)).toBe(true);
      expect(transport.last.sent[transport.last.sent.length - 1]).toEqual(command);
    });

    it("refuse d'envoyer sans connexion démarrée", () => {
      expect(connection.send({ type: "Authenticate", token: "x" })).toBe(false);
    });
  });

  describe("stop", () => {
    it("arrête tout : fermeture normale (1000), plus de reconnexion, état initial", () => {
      connection.start(URL, "tok");
      transport.last.open();
      transport.last.receive(HELLO);
      const first = transport.last;
      connection.stop();
      expect(first.closed).toBe(true);
      expect(first.closeCode).toBe(1000);
      expect(current()).toMatchObject({ status: "idle", bridgeVersion: null });
      scheduler.advance(10 * 60_000);
      expect(transport.connections).toHaveLength(1);
    });

    it("pendant un backoff, annule la reconnexion", () => {
      connection.start(URL, "tok");
      transport.last.serverClose(1006);
      connection.stop();
      scheduler.advance(10 * 60_000);
      expect(transport.connections).toHaveLength(1);
    });

    it("ne notifie rien si aucune connexion n'a été démarrée", () => {
      connection.stop();
      expect(states).toEqual([]);
    });
  });

  describe("start", () => {
    it("après un refus, repart de zéro", () => {
      connection.start(URL, "tok");
      transport.last.serverClose(4001);
      connection.start(URL, "tok");
      expect(transport.connections).toHaveLength(2);
      expect(current()).toMatchObject({ status: "connecting", rejection: null, attempt: 0 });
    });

    it("ferme la connexion précédente", () => {
      connection.start(URL, "tok");
      const old = transport.last;
      connection.start(URL, "tok");
      expect(old.closed).toBe(true);
    });

    it("ignore les événements d'une ancienne connexion", () => {
      connection.start(URL, "tok");
      const old = transport.last;
      connection.start(URL, "tok");
      old.serverClose(4001);
      old.open();
      old.receive(HELLO);
      expect(current().status).toBe("connecting");
      expect(old.sent).toEqual([]);
    });
  });

  describe("appairage par code", () => {
    const CODE = { kind: "code", code: "K7M4QX" } as const;
    const PAIRED: ConnectionSignal = { type: "paired", token: "tok-emis" };
    /** Laisse passer le délai de reconnexion (la seule minuterie en attente après une fermeture). */
    const reconnect = () => scheduler.advance(Math.min(...scheduler.pendingDelays));

    it("envoie Pair une seule fois à l'ouverture", () => {
      connection.start(URL, CODE);
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Pair", code: "K7M4QX" }]);
    });

    it("à la réception de paired : le token est annoncé, la session reste connectée", () => {
      const issued: string[] = [];
      connection.start(URL, CODE, { onTokenIssued: (token) => issued.push(token) });
      transport.last.open();
      transport.last.receive(HELLO);
      transport.last.receive(PAIRED);
      expect(issued).toEqual(["tok-emis"]);
      expect(current().status).toBe("connected");
    });

    it("après paired, la reconnexion passe par Authenticate avec le token, jamais par le code", () => {
      connection.start(URL, CODE, { onTokenIssued: () => {} });
      transport.last.open();
      transport.last.receive(HELLO);
      transport.last.receive(PAIRED);
      transport.last.serverClose(1006);
      reconnect();
      transport.last.open();
      expect(transport.connections).toHaveLength(2);
      expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok-emis" }]);
    });

    it("un second paired est ignoré (le token reçu ne change plus)", () => {
      const issued: string[] = [];
      connection.start(URL, CODE, { onTokenIssued: (token) => issued.push(token) });
      transport.last.open();
      transport.last.receive(HELLO);
      transport.last.receive(PAIRED);
      transport.last.receive({ type: "paired", token: "autre" });
      expect(issued).toEqual(["tok-emis"]);
    });

    it("paired reçu avec un token déjà saisi est ignoré (aucune demande de code)", () => {
      const issued: string[] = [];
      connection.start(URL, "tok", { onTokenIssued: (token) => issued.push(token) });
      transport.last.open();
      transport.last.receive(HELLO);
      transport.last.receive(PAIRED);
      expect(issued).toEqual([]);
    });

    it.each([4005, 4006] as const)("fermeture %i : refus fatal, aucune reconnexion", (code) => {
      connection.start(URL, CODE);
      transport.last.open();
      transport.last.serverClose(code);
      expect(current()).toMatchObject({
        status: "rejected",
        rejection: code === 4005 ? "invalid_code" : "too_many_attempts",
      });
      expect(scheduler.pendingDelays).toHaveLength(0);
      scheduler.advance(10 * 60_000);
      expect(transport.connections).toHaveLength(1);
    });

    it.each(["invalid_code", "too_many_attempts"] as const)(
      "bridge.rejected %s : rejected tout de suite, socket fermée, aucune reconnexion",
      (reason) => {
        connection.start(URL, CODE);
        transport.last.open();
        const first = transport.last;
        first.receive({ type: "rejected", reason, protocolVersion: PROTOCOL_VERSION });
        expect(current()).toMatchObject({ status: "rejected", rejection: reason });
        expect(first.closed).toBe(true);
        scheduler.advance(10 * 60_000);
        expect(transport.connections).toHaveLength(1);
      },
    );

    it("connexion perdue après l'envoi du code, sans paired : liaison interrompue, code non renvoyé", () => {
      connection.start(URL, CODE);
      transport.last.open();
      transport.last.serverClose(1006);
      expect(current()).toMatchObject({ status: "rejected", rejection: "pairing_interrupted" });
      scheduler.advance(10 * 60_000);
      expect(transport.connections).toHaveLength(1);
    });

    it("saturation (1013) après l'envoi du code : liaison interrompue, pas « code refusé »", () => {
      connection.start(URL, CODE);
      transport.last.open();
      transport.last.serverClose(1013);
      expect(current()).toMatchObject({ status: "rejected", rejection: "pairing_interrupted" });
      scheduler.advance(10 * 60_000);
      expect(transport.connections).toHaveLength(1);
    });

    it("chien de garde après l'envoi du code : liaison interrompue, code non renvoyé", () => {
      connection.start(URL, CODE);
      transport.last.open();
      scheduler.advance(HEARTBEAT_TIMEOUT_MS);
      expect(current()).toMatchObject({ status: "rejected", rejection: "pairing_interrupted" });
      scheduler.advance(10 * 60_000);
      expect(transport.connections).toHaveLength(1);
    });

    it("invalid_code reçu : toujours « code refusé » (jamais liaison interrompue)", () => {
      connection.start(URL, CODE);
      transport.last.open();
      transport.last.receive({ type: "rejected", reason: "invalid_code", protocolVersion: 1 });
      expect(current()).toMatchObject({ status: "rejected", rejection: "invalid_code" });
    });

    it("échec d'ouverture avant tout envoi : le code reste utilisable à la reconnexion", () => {
      connection.start(URL, CODE);
      transport.last.serverClose(1006);
      reconnect();
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Pair", code: "K7M4QX" }]);
    });

    it("changer d'adresse après l'envoi du code, sans paired : aucun second Pair, liaison interrompue", () => {
      connection.start(URL, CODE, { onTokenIssued: () => {} });
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Pair", code: "K7M4QX" }]);
      const opened = transport.connections.length;
      connection.retarget("ws://bridge.test:4400");
      expect(transport.connections).toHaveLength(opened);
      expect(transport.connections.flatMap((c) => c.sent)).toEqual([
        { type: "Pair", code: "K7M4QX" },
      ]);
      expect(current()).toMatchObject({ status: "rejected", rejection: "pairing_interrupted" });
      expect(scheduler.pendingDelays).toHaveLength(0);
    });

    it("changer d'adresse après paired rouvre avec le token", () => {
      connection.start(URL, CODE, { onTokenIssued: () => {} });
      transport.last.open();
      transport.last.receive(HELLO);
      transport.last.receive(PAIRED);
      connection.retarget("ws://bridge.test:4400");
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok-emis" }]);
    });
  });

  describe("subscribe", () => {
    it("expose l'état courant et permet de se désabonner", () => {
      const seen: BridgeState[] = [];
      const unsubscribe = connection.subscribe((s) => seen.push(s));
      connection.start(URL, "tok");
      expect(connection.state.status).toBe("connecting");
      unsubscribe();
      transport.last.serverClose(4001);
      expect(seen.map((s) => s.status)).toEqual(["connecting"]);
    });
  });
});
