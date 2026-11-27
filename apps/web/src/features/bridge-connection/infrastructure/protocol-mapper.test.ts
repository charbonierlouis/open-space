import {
  BRIDGE_CLOSE_CODES,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { FATAL_CLOSE_CODES } from "../domain/connection-state";
import { toAppCommand, toConnectionSignal } from "./protocol-mapper";

describe("toAppCommand", () => {
  it("traduit Authenticate en app.hello avec la version du protocole", () => {
    expect(toAppCommand({ type: "Authenticate", token: "tok" })).toEqual({
      type: "app.hello",
      protocolVersion: PROTOCOL_VERSION,
      token: "tok",
    });
  });
});

describe("toAppCommand (Forward)", () => {
  it("transmet le message tel quel", () => {
    const message = { type: "permission.response", requestId: "r1", allow: true };
    expect(toAppCommand({ type: "Forward", message })).toEqual(message);
  });
});

describe("toConnectionSignal", () => {
  it("bridge.hello -> hello", () => {
    const event: BridgeEvent = {
      type: "bridge.hello",
      protocolVersion: PROTOCOL_VERSION,
      bridgeVersion: "1.2.3",
    };
    expect(toConnectionSignal(event)).toEqual({
      type: "hello",
      protocolVersion: PROTOCOL_VERSION,
      bridgeVersion: "1.2.3",
    });
  });

  it("bridge.rejected -> rejected", () => {
    expect(
      toConnectionSignal({ type: "bridge.rejected", reason: "invalid_token", protocolVersion: 3 }),
    ).toEqual({ type: "rejected", reason: "invalid_token", protocolVersion: 3 });
  });

  it("bridge.heartbeat -> heartbeat", () => {
    expect(toConnectionSignal({ type: "bridge.heartbeat", timestamp: 1 })).toEqual({
      type: "heartbeat",
    });
  });

  it("les autres événements ne sont pas des signaux de connexion", () => {
    expect(
      toConnectionSignal({ type: "agent.status", agentId: "a", activity: "idle" } as BridgeEvent),
    ).toBeNull();
  });
});

describe("codes de fermeture fatals du domaine", () => {
  it("restent identiques à BRIDGE_CLOSE_CODES du protocole", () => {
    expect(FATAL_CLOSE_CODES).toEqual({
      [BRIDGE_CLOSE_CODES.invalid_token]: "invalid_token",
      [BRIDGE_CLOSE_CODES.protocol_mismatch]: "protocol_mismatch",
    });
  });
});
