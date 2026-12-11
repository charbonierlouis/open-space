import { MAX_TOOL_NAME_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

const probed = (fields: Record<string, unknown>) =>
  parseBridgeEvent(JSON.stringify({ type: "tools.probed", requestId: "probe-1", ...fields }));

describe("tools.probed : revalidation de la réponse de la sonde (#192)", () => {
  it("serveur ouvert : issue, transport et nom annoncé", () => {
    expect(probed({ outcome: "open", transport: "http", serverName: "Linear" })).toEqual({
      type: "tools.probed",
      requestId: "probe-1",
      outcome: "open",
      transport: "http",
      serverName: "Linear",
    });
  });

  it("recopie champ par champ : un champ inattendu ne passe jamais", () => {
    expect(
      probed({ outcome: "not_mcp", message: "<html>404</html>", headers: { a: "b" } }),
    ).toEqual({ type: "tools.probed", requestId: "probe-1", outcome: "not_mcp" });
  });

  it("serveur ouvert sans transport lisible : message rejeté", () => {
    expect(probed({ outcome: "open" })).toBeNull();
    expect(probed({ outcome: "open", transport: "stdio" })).toBeNull();
  });

  it("nom annoncé hors bornes ou avec un caractère de contrôle : nom retiré, issue gardée", () => {
    const expected = {
      type: "tools.probed",
      requestId: "probe-1",
      outcome: "open",
      transport: "sse",
    };
    expect(probed({ outcome: "open", transport: "sse", serverName: "" })).toEqual(expected);
    expect(
      probed({
        outcome: "open",
        transport: "sse",
        serverName: "x".repeat(MAX_TOOL_NAME_LENGTH + 1),
      }),
    ).toEqual(expected);
    expect(probed({ outcome: "open", transport: "sse", serverName: "A\u0007B" })).toEqual(expected);
    expect(probed({ outcome: "open", transport: "sse", serverName: 42 })).toEqual(expected);
  });

  it("oauth / key_required : transport facultatif, gardé seulement s'il est http ou sse, jamais de nom", () => {
    expect(probed({ outcome: "oauth", serverName: "X" })).toEqual({
      type: "tools.probed",
      requestId: "probe-1",
      outcome: "oauth",
    });
    expect(probed({ outcome: "key_required", transport: "sse" })).toEqual({
      type: "tools.probed",
      requestId: "probe-1",
      outcome: "key_required",
      transport: "sse",
    });
    expect(probed({ outcome: "oauth", transport: "ftp" })).toEqual({
      type: "tools.probed",
      requestId: "probe-1",
      outcome: "oauth",
    });
  });

  it.each(["unreachable", "invalid", "forbidden_address", "rate_limited"])(
    "%s : l'issue seule, sans transport",
    (outcome) => {
      expect(probed({ outcome, transport: "http" })).toEqual({
        type: "tools.probed",
        requestId: "probe-1",
        outcome,
      });
    },
  );

  it("issue inconnue ou requestId illisible : message rejeté", () => {
    expect(probed({ outcome: "maybe" })).toBeNull();
    expect(probed({ outcome: undefined })).toBeNull();
    expect(
      parseBridgeEvent(
        JSON.stringify({
          type: "tools.probed",
          requestId: "a b",
          outcome: "open",
          transport: "http",
        }),
      ),
    ).toBeNull();
    expect(
      parseBridgeEvent(JSON.stringify({ type: "tools.probed", outcome: "invalid" })),
    ).toBeNull();
  });

  it("rejette la commande tools.probe (mauvais sens)", () => {
    expect(
      parseBridgeEvent(JSON.stringify({ type: "tools.probe", requestId: "p", url: "https://x" })),
    ).toBeNull();
  });
});
