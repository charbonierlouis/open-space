import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeEndpoint } from "../../../testing/fake-bridge-endpoint";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { InMemoryPairingStore } from "../../../testing/in-memory-pairing-store";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { BridgeConnection } from "./bridge-connection";
import { ChangeBridgePort } from "./change-bridge-port";
import { ConnectToBridge } from "./connect-to-bridge";
import { DisconnectFromBridge } from "./disconnect-from-bridge";

describe("ChangeBridgePort", () => {
  let transport: FakeBridgeTransport;
  let store: InMemoryPairingStore;
  let connection: BridgeConnection;
  let changePort: ChangeBridgePort;
  let connect: ConnectToBridge;

  beforeEach(() => {
    transport = new FakeBridgeTransport();
    store = new InMemoryPairingStore();
    connection = new BridgeConnection({
      transport,
      scheduler: new ManualScheduler(),
      clock: new FakeClock(),
      random: new FixedRandom(),
    });
    const endpoint = new FakeBridgeEndpoint();
    changePort = new ChangeBridgePort(connection, store, endpoint);
    connect = new ConnectToBridge(connection, store, endpoint);
  });

  it("enregistre le port même sans code, sans ouvrir de connexion", () => {
    expect(changePort.execute(4500)).toBe(4500);
    expect(store.saved).toEqual({ token: "", port: 4500 });
    expect(transport.connections).toHaveLength(0);
  });

  it("reconnecte au nouveau port, avec le même code, quand une connexion est active", () => {
    connect.execute("tok", 4317);
    const first = transport.last;
    expect(changePort.execute(4500)).toBe(4500);
    expect(first.closed).toBe(true);
    expect(transport.last.url).toBe("ws://bridge.test:4500");
    transport.last.open();
    expect(transport.last.sent).toEqual([{ type: "Authenticate", token: "tok" }]);
    expect(store.saved).toEqual({ token: "tok", port: 4500 });
  });

  it("ne reconnecte pas après une déconnexion volontaire, mais retient le port", () => {
    connect.execute("tok", 4317);
    new DisconnectFromBridge(connection).execute();
    const opened = transport.connections.length;
    changePort.execute(4500);
    expect(transport.connections).toHaveLength(opened);
    expect(connection.state.status).toBe("idle");
    expect(store.saved.port).toBe(4500);
  });

  it("même port : aucun effet", () => {
    connect.execute("tok", 4400);
    const opened = transport.connections.length;
    expect(changePort.execute(4400)).toBe(4400);
    expect(transport.connections).toHaveLength(opened);
    expect(transport.last.closed).toBe(false);
  });

  it("même port que le port par défaut non enregistré : aucun effet", () => {
    expect(changePort.execute(4317)).toBe(4317);
    expect(store.saved.port).toBeNull();
  });

  it.each([0, 70000, 12.5, Number.NaN])("port invalide %s : refusé, rien ne change", (port) => {
    connect.execute("tok", 4317);
    const opened = transport.connections.length;
    expect(changePort.execute(port)).toBeNull();
    expect(transport.connections).toHaveLength(opened);
    expect(store.saved.port).toBe(4317);
  });
});
