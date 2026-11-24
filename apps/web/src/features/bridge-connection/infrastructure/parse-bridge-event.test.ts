import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

describe("parseBridgeEvent", () => {
  it("accepte un événement connu", () => {
    expect(parseBridgeEvent('{"type":"bridge.heartbeat","timestamp":1}')).toEqual({
      type: "bridge.heartbeat",
      timestamp: 1,
    });
  });

  it.each(["{cassé", "null", "42", '"x"', '{"type":"inconnu"}', "{}", '{"type":3}'])(
    "rejette %s",
    (raw) => {
      expect(parseBridgeEvent(raw)).toBeNull();
    },
  );

  it("rejette une donnée non textuelle", () => {
    expect(parseBridgeEvent(new ArrayBuffer(2))).toBeNull();
    expect(parseBridgeEvent(undefined)).toBeNull();
  });

  it("rejette une commande de l'app (mauvais sens)", () => {
    expect(parseBridgeEvent('{"type":"app.hello"}')).toBeNull();
  });
});
