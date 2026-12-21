import { describe, expect, it } from "vitest";
import type { ClaudeDesktopConnectorEntry } from "@open-space/shared/domain";
import { claudeDesktopEntryAvailability } from "./claude-desktop-import";

const importable = (name: string): ClaudeDesktopConnectorEntry => ({
  entryId: `e-${name}`,
  sourceName: name,
  secretCount: 0,
  transport: "stdio",
  program: "prog",
  importable: true,
  name,
});

describe("disponibilité d'une entrée de Claude Desktop à l'import (#359)", () => {
  it("importable et absente de Claude Code : cochable", () => {
    expect(claudeDesktopEntryAvailability(importable("youtube"), ["slack"])).toEqual({
      selectable: true,
    });
  });

  it("le motif donné par le bridge est conservé", () => {
    const refused: ClaudeDesktopConnectorEntry = {
      entryId: "e1",
      sourceName: "x",
      secretCount: 0,
      transport: "other",
      importable: false,
      refusal: "unsupported_transport",
    };
    expect(claudeDesktopEntryAvailability(refused, [])).toEqual({
      selectable: false,
      refusal: "unsupported_transport",
    });
  });

  it("le nom figure déjà dans Claude Code (sans casse) : non cochable, « déjà dans Claude Code »", () => {
    expect(claudeDesktopEntryAvailability(importable("YouTube"), ["youtube"])).toEqual({
      selectable: false,
      refusal: "already_in_claude_code",
    });
  });
});
