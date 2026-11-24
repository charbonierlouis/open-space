import { describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { InMemoryPairingStore } from "../../../testing/in-memory-pairing-store";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { BridgeConnection } from "./bridge-connection";
import { ForgetToken } from "./forget-token";

describe("ForgetToken", () => {
  it("déconnecte et oublie le token en gardant le port", () => {
    const transport = new FakeBridgeTransport();
    const store = new InMemoryPairingStore({ token: "tok", port: 4400 });
    const connection = new BridgeConnection({
      transport,
      scheduler: new ManualScheduler(),
      clock: new FakeClock(),
      random: new FixedRandom(),
    });
    connection.start("ws://bridge.test:4400", "tok");
    new ForgetToken(connection, store).execute();
    expect(transport.last.closed).toBe(true);
    expect(connection.state.status).toBe("idle");
    expect(store.saved).toEqual({ token: "", port: 4400 });
  });
});
