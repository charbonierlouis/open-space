import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

const raw = (event: unknown) => JSON.stringify(event);

describe("parseBridgeEvent : discussion avec le CEO (#126)", () => {
  it.each([
    { type: "ceo.delta", requestId: "r1", seq: 0, text: "Bon" },
    { type: "ceo.proposal", requestId: "r1", proposal: { title: "t" } },
    { type: "ceo.done", requestId: "r1", text: "Fini", truncated: false },
    { type: "ceo.chat_failed", requestId: "r1", reason: "timeout", message: "" },
  ])("accepte $type", (event) => {
    expect(parseBridgeEvent(raw(event))).toMatchObject({ type: event.type, requestId: "r1" });
  });

  it.each(["ceo.delta", "ceo.proposal", "ceo.done", "ceo.chat_failed"])(
    "rejette %s sans requestId lisible",
    (type) => {
      expect(parseBridgeEvent(raw({ type }))).toBeNull();
      expect(parseBridgeEvent(raw({ type, requestId: 3 }))).toBeNull();
      expect(parseBridgeEvent(raw({ type, requestId: "a b" }))).toBeNull();
      expect(parseBridgeEvent(raw({ type, requestId: "x".repeat(65) }))).toBeNull();
    },
  );

  it("rejette les commandes ceo.message et ceo.chat_cancel (mauvais sens)", () => {
    expect(parseBridgeEvent(raw({ type: "ceo.message", requestId: "r1" }))).toBeNull();
    expect(parseBridgeEvent(raw({ type: "ceo.chat_cancel", requestId: "r1" }))).toBeNull();
  });
});
