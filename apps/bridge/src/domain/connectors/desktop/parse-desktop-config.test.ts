import { MAX_CLAUDE_DESKTOP_CONNECTORS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseDesktopConfig } from "./parse-desktop-config";

describe("parseDesktopConfig", () => {
  it("lit un serveur stdio avec ses arguments et ses variables", () => {
    const result = parseDesktopConfig({
      mcpServers: {
        youtube: { command: "C:\\bin\\youtube-mcp.exe", args: ["--x"], env: { A: "1", B: "2" } },
      },
    });
    expect(result).toEqual({
      ok: true,
      truncated: false,
      declarations: [
        {
          name: "youtube",
          transport: "stdio",
          command: "C:\\bin\\youtube-mcp.exe",
          args: ["--x"],
          env: { A: "1", B: "2" },
          url: undefined,
          headers: {},
        },
      ],
    });
  });

  it("lit un serveur distant (type http ou sse, url, headers)", () => {
    const result = parseDesktopConfig({
      mcpServers: {
        a: { type: "http", url: "https://x.test/mcp", headers: { Authorization: "Bearer z" } },
        b: { type: "sse", url: "https://y.test/sse" },
      },
    });
    expect(result.ok && result.declarations.map((d) => d.transport)).toEqual(["http", "sse"]);
    expect(result.ok && result.declarations[0]?.headers).toEqual({ Authorization: "Bearer z" });
  });

  it("transport inconnu ou sans commande ni url : `unsupported`", () => {
    const result = parseDesktopConfig({
      mcpServers: { w: { type: "ws", url: "wss://x" }, v: {}, n: 3 },
    });
    expect(result.ok && result.declarations.map((d) => d.transport)).toEqual([
      "unsupported",
      "unsupported",
      "unsupported",
    ]);
  });

  it("http/sse avec url non textuelle : transport conservé (refusé à l'évaluation)", () => {
    const result = parseDesktopConfig({ mcpServers: { a: { type: "http", url: 3 } } });
    expect(result.ok && result.declarations[0]?.transport).toBe("http");
  });

  it("`mcpServers` absent : liste vide", () => {
    expect(parseDesktopConfig({ theme: "dark" })).toEqual({
      ok: true,
      truncated: false,
      declarations: [],
    });
  });

  it.each([null, 3, "x", [], { mcpServers: [] }, { mcpServers: "x" }])(
    "forme inattendue %j : `invalid`",
    (json) => {
      expect(parseDesktopConfig(json)).toEqual({ ok: false, reason: "invalid" });
    },
  );

  it("au plus MAX_CLAUDE_DESKTOP_CONNECTORS entrées (#358), au-delà `truncated`", () => {
    const mcpServers = Object.fromEntries(
      Array.from({ length: MAX_CLAUDE_DESKTOP_CONNECTORS + 5 }, (_, i) => [
        `s${i}`,
        { command: "x" },
      ]),
    );
    const result = parseDesktopConfig({ mcpServers });
    expect(result.ok && result.declarations).toHaveLength(MAX_CLAUDE_DESKTOP_CONNECTORS);
    expect(result.ok && result.truncated).toBe(true);
  });
});
