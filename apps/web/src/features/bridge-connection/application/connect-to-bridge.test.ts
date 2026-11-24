import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeEndpoint } from "../../../testing/fake-bridge-endpoint";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { InMemoryPairingStore } from "../../../testing/in-memory-pairing-store";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { BridgeConnection } from "./bridge-connection";
import { MAX_TOKEN_LENGTH } from "../domain/pairing";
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
    expect(connectToBridge.execute("a".repeat(MAX_TOKEN_LENGTH + 1), 4317)).toBeNull();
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
});
