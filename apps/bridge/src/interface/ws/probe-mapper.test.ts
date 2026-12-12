import { describe, expect, it } from "vitest";
import type { ProbeResult } from "../../domain/tools/probe/probe-outcome";
import { toToolsProbed } from "./probe-mapper";

describe("toToolsProbed (#192)", () => {
  it("open : issue, transport et nom", () => {
    expect(toToolsProbed("r1", { outcome: "open", transport: "http", serverName: "Acme" })).toEqual(
      {
        type: "tools.probed",
        requestId: "r1",
        outcome: "open",
        transport: "http",
        serverName: "Acme",
      },
    );
  });

  it("open en sse, sans nom : pas de champ serverName", () => {
    const event = toToolsProbed("r1", { outcome: "open", transport: "sse" });
    expect(event).toEqual({
      type: "tools.probed",
      requestId: "r1",
      outcome: "open",
      transport: "sse",
    });
    expect("serverName" in event).toBe(false);
  });

  it.each(["oauth", "key_required"] as const)(
    "%s : transport seulement s'il est connu",
    (outcome) => {
      expect(toToolsProbed("r1", { outcome })).toEqual({
        type: "tools.probed",
        requestId: "r1",
        outcome,
      });
      expect(toToolsProbed("r1", { outcome, transport: "sse" })).toEqual({
        type: "tools.probed",
        requestId: "r1",
        outcome,
        transport: "sse",
      });
    },
  );

  it.each(["not_mcp", "unreachable", "invalid", "forbidden_address", "rate_limited"] as const)(
    "%s : l'issue seule",
    (outcome) => {
      expect(toToolsProbed("r1", { outcome })).toEqual({
        type: "tools.probed",
        requestId: "r1",
        outcome,
      });
    },
  );

  it("recopie champ par champ : un champ superflu du domaine n'atteint jamais le message", () => {
    const leaky = {
      outcome: "oauth",
      transport: "sse",
      serverName: "ne-doit-pas-passer",
      body: "SECRET-CORPS",
      headers: { authorization: "Bearer x" },
    } as unknown as ProbeResult;
    const event = toToolsProbed("r1", leaky);
    expect(event).toEqual({
      type: "tools.probed",
      requestId: "r1",
      outcome: "oauth",
      transport: "sse",
    });
    expect(JSON.stringify(event)).not.toContain("SECRET");

    const leakyOpen = {
      outcome: "open",
      transport: "http",
      serverName: "Acme",
      body: "SECRET-CORPS",
    } as unknown as ProbeResult;
    expect(Object.keys(toToolsProbed("r1", leakyOpen)).sort()).toEqual([
      "outcome",
      "requestId",
      "serverName",
      "transport",
      "type",
    ]);
    const leakyInvalid = {
      outcome: "invalid",
      transport: "http",
      serverName: "x",
    } as unknown as ProbeResult;
    expect(Object.keys(toToolsProbed("r1", leakyInvalid)).sort()).toEqual([
      "outcome",
      "requestId",
      "type",
    ]);
  });
});
