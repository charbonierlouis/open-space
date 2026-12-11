import { describe, expect, it } from "vitest";
import {
  interpretEventStreamResponse,
  interpretFailure,
  interpretInitializeResponse,
} from "./interpret-probe";
import type { ProbeExchange } from "./probe-outcome";

const exchange = (status: number, over: Partial<ProbeExchange> = {}): ProbeExchange => ({
  status,
  body: "",
  ...over,
});

const INITIALIZED = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  result: { protocolVersion: "2025-06-18", serverInfo: { name: "acme", title: "Acme" } },
});

describe("interpretInitializeResponse (POST initialize)", () => {
  it("200 JSON valide : ouvert, avec le serverInfo annoncé", () => {
    expect(
      interpretInitializeResponse(
        exchange(200, { contentType: "application/json", body: INITIALIZED }),
      ),
    ).toEqual({ kind: "open", serverInfo: { name: "acme", title: "Acme" } });
  });

  it("200 flux SSE portant la réponse : ouvert", () => {
    expect(
      interpretInitializeResponse(
        exchange(200, {
          contentType: "text/event-stream",
          body: `event: message\ndata: ${INITIALIZED}\n\n`,
        }),
      ),
    ).toEqual({ kind: "open", serverInfo: { name: "acme", title: "Acme" } });
  });

  it("erreur JSON-RPC (un nœud quelconque) : not_mcp", () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "x" } });
    expect(
      interpretInitializeResponse(exchange(200, { contentType: "application/json", body })),
    ).toEqual({ kind: "not_mcp" });
  });

  it("200 HTML ou JSON quelconque : not_mcp", () => {
    expect(
      interpretInitializeResponse(
        exchange(200, { contentType: "text/html", body: "<html></html>" }),
      ),
    ).toEqual({ kind: "not_mcp" });
    expect(
      interpretInitializeResponse(
        exchange(200, { contentType: "application/json", body: '{"ok":true}' }),
      ),
    ).toEqual({ kind: "not_mcp" });
  });

  it("401 : défi à instruire, avec le WWW-Authenticate", () => {
    expect(
      interpretInitializeResponse(
        exchange(401, { wwwAuthenticate: 'Bearer resource_metadata="https://x/.well-known/y"' }),
      ),
    ).toEqual({
      kind: "challenge",
      wwwAuthenticate: 'Bearer resource_metadata="https://x/.well-known/y"',
    });
    expect(interpretInitializeResponse(exchange(401))).toEqual({ kind: "challenge" });
  });

  it("403 : clé requise", () => {
    expect(interpretInitializeResponse(exchange(403))).toEqual({ kind: "key_required" });
  });

  it.each([400, 404, 405, 406, 410, 415, 422])(
    "%i : repli sur l'ancien transport SSE",
    (status) => {
      expect(interpretInitializeResponse(exchange(status))).toEqual({ kind: "try_sse" });
    },
  );

  it.each([429, 500, 502, 503, 599])("%i : injoignable", (status) => {
    expect(interpretInitializeResponse(exchange(status))).toEqual({ kind: "unreachable" });
  });

  it.each([204, 301, 302, 303, 304, 100])("%i : not_mcp", (status) => {
    expect(interpretInitializeResponse(exchange(status))).toEqual({ kind: "not_mcp" });
  });

  it("n'expose jamais le corps", () => {
    const step = interpretInitializeResponse(
      exchange(404, { body: "SECRET-CORPS", wwwAuthenticate: undefined }),
    );
    expect(JSON.stringify(step)).not.toContain("SECRET");
  });
});

describe("interpretEventStreamResponse (GET SSE, ancien transport)", () => {
  it("200 flux dont le premier événement est endpoint : ouvert", () => {
    expect(
      interpretEventStreamResponse(
        exchange(200, {
          contentType: "text/event-stream; charset=utf-8",
          body: "event: endpoint\ndata: /messages?session_id=1\n\n",
        }),
      ),
    ).toEqual({ kind: "open" });
  });

  it("passe les commentaires de maintien avant le premier événement", () => {
    expect(
      interpretEventStreamResponse(
        exchange(200, {
          contentType: "text/event-stream",
          body: ": ping\n\nevent: endpoint\ndata: /m\n\n",
        }),
      ),
    ).toEqual({ kind: "open" });
  });

  it.each([
    ["premier événement autre qu'endpoint", "event: message\ndata: {}\n\n"],
    ["endpoint sans donnée", "event: endpoint\ndata:\n\n"],
    ["aucun événement complet", "event: endpoint\ndata: /m"],
    ["rien", ""],
  ])("flux invalide (%s) : not_mcp", (_label, body) => {
    expect(
      interpretEventStreamResponse(exchange(200, { contentType: "text/event-stream", body })),
    ).toEqual({ kind: "not_mcp" });
  });

  it("200 sans type text/event-stream : not_mcp", () => {
    expect(
      interpretEventStreamResponse(
        exchange(200, { contentType: "text/html", body: "event: endpoint\ndata: /m\n\n" }),
      ),
    ).toEqual({ kind: "not_mcp" });
  });

  it("401 : défi ; 403 : clé requise", () => {
    expect(interpretEventStreamResponse(exchange(401, { wwwAuthenticate: "Bearer" }))).toEqual({
      kind: "challenge",
      wwwAuthenticate: "Bearer",
    });
    expect(interpretEventStreamResponse(exchange(403))).toEqual({ kind: "key_required" });
  });

  it.each([404, 405, 429, 500, 302])("%i : not_mcp", (status) => {
    expect(interpretEventStreamResponse(exchange(status))).toEqual({ kind: "not_mcp" });
  });
});

describe("interpretFailure", () => {
  it.each(["network", "timeout", "aborted"] as const)("%s : injoignable", (reason) => {
    expect(interpretFailure(reason)).toBe("unreachable");
  });
  it.each(["too_large", "redirect_refused"] as const)("%s : not_mcp", (reason) => {
    expect(interpretFailure(reason)).toBe("not_mcp");
  });
});
