import { CLAUDE_DESKTOP_ENTRY_ID_PATTERN } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import type { DesktopDiscovery } from "../../application/discover-desktop-connectors";
import { toClaudeDesktopDiscovered } from "./claude-desktop-mapper";

const entry = (over: Record<string, unknown> = {}) => ({
  entryId: "entry-1",
  originalName: "YouTube MCP",
  proposedName: "youtube-mcp" as string | null,
  transport: "stdio" as const,
  program: "youtube-mcp.exe" as string | null,
  address: null as string | null,
  secretCount: 2,
  importable: true,
  reason: null,
  ...over,
});

const ok = (entries: unknown[], truncated = false) =>
  ({ state: "ok", entries, truncated }) as unknown as DesktopDiscovery;

describe("toClaudeDesktopDiscovered (#358)", () => {
  it("entrée importable : originalName devient sourceName, proposedName devient name, null devient absent", () => {
    expect(toClaudeDesktopDiscovered(ok([entry()]))).toEqual({
      type: "connectors.claude_desktop_discovered",
      state: "ok",
      truncated: false,
      entries: [
        {
          entryId: "entry-1",
          sourceName: "YouTube MCP",
          name: "youtube-mcp",
          transport: "stdio",
          program: "youtube-mcp.exe",
          secretCount: 2,
          importable: true,
        },
      ],
    });
  });

  it("entrée distante : address devient url", () => {
    const event = toClaudeDesktopDiscovered(
      ok([entry({ transport: "http", program: null, address: "https://a.b/mcp" })]),
    );
    expect(event).toMatchObject({
      entries: [{ transport: "http", url: "https://a.b/mcp" }],
    });
    expect(JSON.stringify(event)).not.toContain("program");
  });

  it("entrée refusée : reason devient refusal, nom absent s'il n'y en a pas", () => {
    const event = toClaudeDesktopDiscovered(
      ok([
        entry({
          proposedName: null,
          importable: false,
          reason: "invalid_name",
          program: null,
        }),
      ]),
    );
    const mapped = (event as unknown as { entries: Record<string, unknown>[] }).entries[0]!;
    expect(mapped).toMatchObject({ importable: false, refusal: "invalid_name" });
    expect("name" in mapped).toBe(false);
    expect("program" in mapped).toBe(false);
  });

  it("transport `unsupported` : `other`, toujours refusé en unsupported_transport", () => {
    const event = toClaudeDesktopDiscovered(
      ok([
        entry({
          transport: "unsupported",
          program: null,
          proposedName: "ws",
          importable: false,
          reason: "unsupported_transport",
        }),
      ]),
    );
    expect(event).toMatchObject({
      entries: [
        { transport: "other", importable: false, refusal: "unsupported_transport", name: "ws" },
      ],
    });
  });

  it("secretCount (déjà plafonné par le résumé) et truncated transmis", () => {
    const event = toClaudeDesktopDiscovered(ok([entry({ secretCount: 99 })], true));
    expect(event).toMatchObject({ truncated: true, entries: [{ secretCount: 99 }] });
  });

  it("états sans entrée : unsupported devient unsupported_platform, les autres passent tels quels", () => {
    expect(toClaudeDesktopDiscovered({ state: "unsupported" })).toEqual({
      type: "connectors.claude_desktop_discovered",
      state: "unsupported_platform",
    });
    for (const state of ["absent", "unreadable", "invalid", "too_large"] as const) {
      expect(toClaudeDesktopDiscovered({ state })).toEqual({
        type: "connectors.claude_desktop_discovered",
        state,
      });
    }
  });

  it("une entrée dont l'identifiant sort du motif est écartée", () => {
    const event = toClaudeDesktopDiscovered(ok([entry({ entryId: "mauvais id" }), entry()]));
    expect((event as { entries: unknown[] }).entries).toHaveLength(1);
    expect(CLAUDE_DESKTOP_ENTRY_ID_PATTERN.test("entry-1")).toBe(true);
  });

  it("entrée importable sans nom proposé : écartée plutôt qu'envoyée", () => {
    const event = toClaudeDesktopDiscovered(
      ok([entry({ proposedName: null, importable: true, reason: null }), entry({ entryId: "e2" })]),
    );
    expect(
      (event as unknown as { entries: { entryId: string }[] }).entries.map((e) => e.entryId),
    ).toEqual(["e2"]);
  });

  it("entrée refusée sans motif : écartée", () => {
    const event = toClaudeDesktopDiscovered(ok([entry({ importable: false, reason: null })]));
    expect((event as unknown as { entries: unknown[] }).entries).toEqual([]);
  });
});
