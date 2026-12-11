import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import type { ConnectionSignal } from "../domain/signals";
import { BridgeConnection } from "./bridge-connection";

const URL = "ws://bridge.test:4317";
const hello = (protocolVersion: number): ConnectionSignal => ({
  type: "hello",
  protocolVersion,
  bridgeVersion: "1.0.0",
  launchMode: "desktop",
});

describe("BridgeConnection : outils installés dans Claude (#148)", () => {
  let transport: FakeBridgeTransport;
  let connection: BridgeConnection;

  const connect = (version: number) => {
    connection.start(URL, "tok");
    transport.last.open();
    transport.last.receive(hello(version));
  };

  beforeEach(() => {
    transport = new FakeBridgeTransport();
    connection = new BridgeConnection({
      transport,
      scheduler: new ManualScheduler(),
      clock: new FakeClock(1),
      random: new FixedRandom(1),
    });
  });

  it("envoie tools.discover quand la version négociée atteint 16", () => {
    connect(16);
    expect(connection.channel.post({ type: "tools.discover" })).toBe(true);
    expect(transport.last.sent.at(-1)).toEqual({
      type: "Forward",
      message: { type: "tools.discover" },
    });
  });

  it("n'envoie ni tools.discover ni tools.store_secrets sous la v16 négociée", () => {
    connect(15);
    const before = transport.last.sent.length;
    expect(connection.channel.post({ type: "tools.discover" })).toBe(false);
    expect(
      connection.channel.post({
        type: "tools.store_secrets",
        requestId: "r1",
        entries: [{ entryId: "e1", toolId: "github" }],
      }),
    ).toBe(false);
    expect(transport.last.sent).toHaveLength(before);
  });

  it("envoie tools.store_secrets en v16", () => {
    connect(16);
    expect(
      connection.channel.post({ type: "tools.store_secrets", requestId: "r1", entries: [] }),
    ).toBe(true);
  });

  it("les autres commandes restent permises en v15", () => {
    connect(15);
    expect(connection.channel.post({ type: "tools.check", tools: [] })).toBe(true);
  });
});
