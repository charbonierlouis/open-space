import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const parse = (raw: unknown) => parseAppCommand(JSON.stringify(raw));

describe("bridge.update (#155)", () => {
  it("traduit la demande, force absent ou booléen", () => {
    expect(parse({ type: "bridge.update", requestId: "r1" })).toEqual({
      ok: true,
      command: { kind: "update", requestId: "r1", force: false },
    });
    expect(parse({ type: "bridge.update", requestId: "r1", force: true })).toEqual({
      ok: true,
      command: { kind: "update", requestId: "r1", force: true },
    });
  });

  it.each([
    { type: "bridge.update" },
    { type: "bridge.update", requestId: "" },
    { type: "bridge.update", requestId: 5 },
    { type: "bridge.update", requestId: "x".repeat(201) },
    { type: "bridge.update", requestId: "r1", force: "oui" },
  ])("refuse %j", (raw) => {
    expect(parse(raw)).toMatchObject({ ok: false });
  });
});

describe("plage de protocole de app.hello / app.pair (#155)", () => {
  it("sans max : la plage reste réduite au minimum (site v12)", () => {
    expect(parse({ type: "app.hello", protocolVersion: 12, token: "t" })).toEqual({
      ok: true,
      command: { kind: "hello", protocolVersion: 12, token: "t" },
    });
  });

  it("avec max : transmis tel quel", () => {
    expect(
      parse({ type: "app.hello", protocolVersion: 12, maxProtocolVersion: 13, token: "t" }),
    ).toEqual({
      ok: true,
      command: { kind: "hello", protocolVersion: 12, maxProtocolVersion: 13, token: "t" },
    });
    expect(
      parse({ type: "app.pair", protocolVersion: 12, maxProtocolVersion: 12, code: "K7M4QX" }),
    ).toEqual({
      ok: true,
      command: { kind: "pair", protocolVersion: 12, maxProtocolVersion: 12, code: "K7M4QX" },
    });
  });

  it.each([
    { protocolVersion: 0 },
    { protocolVersion: -1 },
    { protocolVersion: 1.5 },
    { protocolVersion: 12, maxProtocolVersion: 11 },
    { protocolVersion: 12, maxProtocolVersion: 0 },
    { protocolVersion: 12, maxProtocolVersion: 13.5 },
    { protocolVersion: 12, maxProtocolVersion: "13" },
    { protocolVersion: 12, maxProtocolVersion: null },
    { protocolVersion: 1e308 * 10 },
  ])("refuse la plage %j (invalid_message)", (range) => {
    expect(parse({ type: "app.hello", token: "t", ...range }).ok).toBe(false);
    expect(parse({ type: "app.pair", code: "K7M4QX", ...range }).ok).toBe(false);
  });
});
