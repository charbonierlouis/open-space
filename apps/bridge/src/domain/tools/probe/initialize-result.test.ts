import { describe, expect, it } from "vitest";
import { hasInitializeResult, readInitializeResult } from "./initialize-result";

const reply = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    result: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      serverInfo: { name: "acme", title: "Acme" },
    },
    ...over,
  });

describe("readInitializeResult", () => {
  it("réponse JSON valide : le serverInfo annoncé", () => {
    expect(readInitializeResult("application/json", reply())).toEqual({
      name: "acme",
      title: "Acme",
    });
  });

  it("accepte un paramètre de type de contenu et la casse", () => {
    expect(readInitializeResult("Application/JSON; charset=utf-8", reply())).toEqual({
      name: "acme",
      title: "Acme",
    });
  });

  it("sans titre : le nom seul", () => {
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: "x", serverInfo: { name: "acme" } },
    });
    expect(readInitializeResult("application/json", body)).toEqual({ name: "acme" });
  });

  it("flux SSE : lit la réponse du premier événement qui la porte", () => {
    const body = `event: message\ndata: ${reply()}\n\n`;
    expect(readInitializeResult("text/event-stream", body)).toEqual({
      name: "acme",
      title: "Acme",
    });
  });

  it("flux SSE : passe les événements qui ne la portent pas", () => {
    const other = JSON.stringify({ jsonrpc: "2.0", method: "notifications/message", params: {} });
    const body = `: ping\n\ndata: ${other}\n\ndata: ${reply()}\n\n`;
    expect(readInitializeResult("text/event-stream", body)?.name).toBe("acme");
  });

  it("flux SSE : dernier événement sans ligne vide finale accepté une fois le flux fini", () => {
    expect(readInitializeResult("text/event-stream", `data: ${reply()}`)?.name).toBe("acme");
  });

  it.each([
    ["erreur JSON-RPC", reply({ result: undefined, error: { code: -32601, message: "x" } })],
    ["autre id", reply({ id: 2 })],
    ["id absent", reply({ id: undefined })],
    ["sans jsonrpc 2.0", reply({ jsonrpc: "1.0" })],
    [
      "protocolVersion absente",
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: { serverInfo: { name: "a" } } }),
    ],
    [
      "serverInfo.name absent",
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "x", serverInfo: {} } }),
    ],
    [
      "serverInfo.name non chaîne",
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { protocolVersion: "x", serverInfo: { name: 3 } },
      }),
    ],
    ["JSON illisible", "<html>"],
    ["tableau", "[]"],
    ["vide", ""],
  ])("refuse : %s", (_label, body) => {
    expect(readInitializeResult("application/json", body)).toBeUndefined();
  });

  it("type de contenu inattendu : refusé", () => {
    expect(readInitializeResult("text/html", reply())).toBeUndefined();
    expect(readInitializeResult(undefined, reply())).toBeUndefined();
  });
});

describe("hasInitializeResult (arrêt de lecture)", () => {
  it("vrai dès qu'un événement complet porte la réponse", () => {
    expect(hasInitializeResult(`data: ${reply()}\n\n`)).toBe(true);
  });
  it("faux tant que l'événement n'est pas complet", () => {
    expect(hasInitializeResult(`data: ${reply()}`)).toBe(false);
    expect(hasInitializeResult('data: {"jsonrpc"')).toBe(false);
  });
  it("vrai pour un corps JSON complet", () => {
    expect(hasInitializeResult(reply())).toBe(true);
  });
  it("faux pour du texte quelconque", () => {
    expect(hasInitializeResult("<html>")).toBe(false);
  });
});
