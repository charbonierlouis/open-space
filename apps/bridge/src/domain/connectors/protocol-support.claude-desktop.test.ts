import { describe, expect, it } from "vitest";
import { supportsClaudeDesktopImport } from "./protocol-support";

describe("supportsClaudeDesktopImport (#358, v29)", () => {
  it("vrai à partir de la v29, faux en dessous", () => {
    expect(supportsClaudeDesktopImport(29)).toBe(true);
    expect(supportsClaudeDesktopImport(30)).toBe(true);
    expect(supportsClaudeDesktopImport(28)).toBe(false);
    expect(supportsClaudeDesktopImport(27)).toBe(false);
  });
});
