import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

describe("claude.login (#216)", () => {
  it("traduit la demande, sans champ", () => {
    expect(parseAppCommand(JSON.stringify({ type: "claude.login" }))).toEqual({
      ok: true,
      command: { kind: "startClaudeLogin" },
    });
  });

  it("ignore tout champ superflu : le site ne choisit ni programme ni argument", () => {
    const parsed = parseAppCommand(
      JSON.stringify({ type: "claude.login", command: "calc.exe", executable: "x", args: ["y"] }),
    );
    expect(parsed).toEqual({ ok: true, command: { kind: "startClaudeLogin" } });
  });
});
