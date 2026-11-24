import { describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { BridgeConnection } from "./bridge-connection";
import { DisconnectFromBridge } from "./disconnect-from-bridge";

describe("DisconnectFromBridge", () => {
  it("ferme la connexion et revient à l'état inactif", () => {
    const transport = new FakeBridgeTransport();
    const connection = new BridgeConnection({
      transport,
      scheduler: new ManualScheduler(),
      clock: new FakeClock(),
      random: new FixedRandom(),
    });
    connection.start("ws://bridge.test:4317", "tok");
    new DisconnectFromBridge(connection).execute();
    expect(transport.last.closed).toBe(true);
    expect(connection.state.status).toBe("idle");
  });
});
