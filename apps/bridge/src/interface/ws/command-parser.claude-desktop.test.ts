import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const parse = (message: unknown) => parseAppCommand(JSON.stringify(message));

describe("connectors.discover_claude_desktop (#358)", () => {
  it("sans champ : découverte", () => {
    expect(parse({ type: "connectors.discover_claude_desktop" })).toEqual({
      ok: true,
      command: { kind: "discoverClaudeDesktop" },
    });
  });

  it("un champ inconnu est refusé (le site ne désigne aucun fichier)", () => {
    expect(parse({ type: "connectors.discover_claude_desktop", path: "C:\\x.json" })).toMatchObject(
      { ok: false },
    );
  });
});

describe("connector.import (#358)", () => {
  it("requestId et entryId conformes : demande d'import", () => {
    expect(parse({ type: "connector.import", requestId: "req-1", entryId: "Ab_-09" })).toEqual({
      ok: true,
      command: { kind: "importDesktopConnector", requestId: "req-1", entryId: "Ab_-09" },
    });
  });

  it("requestId hors motif : refusé", () => {
    for (const requestId of [undefined, "", "a b", "x".repeat(500), 12]) {
      expect(parse({ type: "connector.import", requestId, entryId: "abc" })).toMatchObject({
        ok: false,
      });
    }
  });

  it("entryId hors motif : refusé", () => {
    for (const entryId of [undefined, "", "a b", "../x", "x".repeat(65), 3, null]) {
      expect(parse({ type: "connector.import", requestId: "req-1", entryId })).toMatchObject({
        ok: false,
      });
    }
  });

  it("un champ inconnu (nouveau nom, arguments, commande) est refusé", () => {
    for (const extra of [{ name: "autre" }, { args: ["x"] }, { command: "calc" }]) {
      expect(
        parse({ type: "connector.import", requestId: "req-1", entryId: "abc", ...extra }),
      ).toMatchObject({ ok: false });
    }
  });
});
