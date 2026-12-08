import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import type { BridgeState } from "../domain/connection-state";
import { BridgeConnection } from "./bridge-connection";
import { ObserveBridgeConnection } from "./observe-bridge-connection";

function setup() {
  const transport = new FakeBridgeTransport();
  const connection = new BridgeConnection({
    transport,
    scheduler: new ManualScheduler(),
    clock: new FakeClock(),
    random: new FixedRandom(),
  });
  return { transport, connection, observe: new ObserveBridgeConnection(connection) };
}

describe("ObserveBridgeConnection", () => {
  it("expose l'état courant", () => {
    const { connection, observe } = setup();
    expect(observe.current().status).toBe("idle");
    connection.start("ws://bridge.test:4317", "tok");
    expect(observe.current().status).toBe("connecting");
  });

  it("notifie les changements d'état puis cesse après désabonnement", () => {
    const { transport, connection, observe } = setup();
    const seen: BridgeState[] = [];
    const unsubscribe = observe.subscribe((s) => seen.push(s));
    connection.start("ws://bridge.test:4317", "tok");
    transport.last.open();
    transport.last.receive({
      type: "hello",
      protocolVersion: PROTOCOL_VERSION,
      bridgeVersion: "1.0.0",
    });
    expect(seen.map((s) => s.status)).toEqual(["connecting", "connected"]);
    unsubscribe();
    connection.stop();
    expect(seen).toHaveLength(2);
  });
});
