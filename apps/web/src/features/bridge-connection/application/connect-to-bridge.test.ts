import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeEndpoint } from "../../../testing/fake-bridge-endpoint";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { InMemoryPairingStore } from "../../../testing/in-memory-pairing-store";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { BridgeConnection } from "./bridge-connection";
import { MAX_TOKEN_BYTES } from "../domain/pairing";
import { ConnectToBridge } from "./connect-to-bridge";

describe("ConnectToBridge", () => {
  let transport: FakeBridgeTransport;
  let store: InMemoryPairingStore;
  let connection: BridgeConnection;
  let connectToBridge: ConnectToBridge;

  beforeEach(() => {
    transport = new FakeBridgeTransport();
    store = new InMemoryPairingStore();
    connection = new BridgeConnection({
      transport,
      scheduler: new ManualScheduler(),
      clock: new FakeClock(),
      random: new FixedRandom(),
    });
    connectToBridge = new ConnectToBridge(connection, store, new FakeBridgeEndpoint());
  });

  it("rogne le token, l'enregistre avec le port et ouvre la connexion", () => {
    const pairing = connectToBridge.execute("  tok  ", 4400);
    expect(pairing).toEqual({ token: "tok", port: 4400 });
    expect(store.saved).toEqual({ token: "tok", port: 4400 });
    expect(transport.last.url).toBe("ws://bridge.test:4400");
    transport.last.open();
    expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok" }]);
  });

  it.each([
    ["token vide", "   ", 4317],
    ["port invalide", "tok", 0],
  ])("ne fait rien (%s)", (_name, token, port) => {
    expect(connectToBridge.execute(token, port)).toBeNull();
    expect(transport.connections).toHaveLength(0);
    expect(store.saved).toEqual({ token: "", port: null });
  });

  it("refuse un token trop long sans tenter la connexion ni l'enregistrer", () => {
    expect(connectToBridge.execute("a".repeat(MAX_TOKEN_BYTES + 1), 4317)).toBeNull();
    expect(transport.connections).toHaveLength(0);
    expect(store.saved).toEqual({ token: "", port: null });
  });

  it("remplace la connexion en cours", () => {
    connectToBridge.execute("a", 4317);
    const first = transport.last;
    connectToBridge.execute("b", 4317);
    expect(first.closed).toBe(true);
    expect(transport.connections).toHaveLength(2);
  });

  describe("avec un code d'appairage", () => {
    const pair = () => {
      const issued: string[] = [];
      const result = connectToBridge.execute("k7m-4qx", 4400, (token) => issued.push(token));
      return { result, issued };
    };

    it("enregistre le port tout de suite, pas le code, et envoie le code normalisé", () => {
      const { result } = pair();
      expect(result).toEqual({ port: 4400, token: null });
      expect(store.saved).toEqual({ token: "", port: 4400 });
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Pair", code: "K7M4QX" }]);
    });

    it("enregistre le token (avec le port) à la réception de paired, et prévient l'appelant", () => {
      const { issued } = pair();
      transport.last.open();
      transport.last.receive({ type: "hello", protocolVersion: 5, bridgeVersion: "1" });
      transport.last.receive({ type: "paired", token: "tok-emis" });
      expect(store.saved).toEqual({ token: "tok-emis", port: 4400 });
      expect(issued).toEqual(["tok-emis"]);
    });

    it("ne stocke jamais le code, même après refus", () => {
      pair();
      transport.last.open();
      transport.last.serverClose(4005);
      expect(JSON.stringify(store.saved)).not.toContain("K7M4QX");
      expect(store.saved.token).toBe("");
    });

    it("ne stocke aucun token tant que paired n'est pas reçu", () => {
      pair();
      transport.last.open();
      expect(store.saved.token).toBe("");
    });
  });

  describe("code déjà consommé", () => {
    const pairThenDisconnect = () => {
      connectToBridge.execute("K7M-4QX", 4400);
      transport.last.open();
      transport.last.receive({ type: "hello", protocolVersion: 5, bridgeVersion: "1" });
      transport.last.receive({ type: "paired", token: "tok-emis" });
      connection.stop();
    };

    it("relier avec la saisie restée dans le champ : aucun Pair, reconnexion par Authenticate", () => {
      pairThenDisconnect();
      const request = connectToBridge.execute("K7M-4QX", 4400);
      expect(request).toEqual({ port: 4400, token: "tok-emis" });
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok-emis" }]);
      expect(
        transport.connections.flatMap((c) => c.sent).filter((m) => m.type === "Pair"),
      ).toHaveLength(1);
    });

    it("un autre code saisi reste un nouvel appairage", () => {
      pairThenDisconnect();
      connectToBridge.execute("ABCDEF", 4400);
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Pair", code: "ABCDEF" }]);
    });
  });

  describe("reprise avec un token enregistré", () => {
    it("un token de six caractères de l'alphabet n'est pas pris pour un code", () => {
      expect(connectToBridge.withToken("K7M4QX", 4400)).toEqual({ port: 4400, token: "K7M4QX" });
      transport.last.open();
      expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "K7M4QX" }]);
    });

    it("refuse un token vide ou un port invalide", () => {
      expect(connectToBridge.withToken("  ", 4400)).toBeNull();
      expect(connectToBridge.withToken("tok", 0)).toBeNull();
      expect(transport.connections).toHaveLength(0);
    });
  });
});
