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

  it("rejette les événements du bridge reçus comme commandes (mauvais sens)", () => {
    for (const type of ["claude.login_started", "claude.login_failed"]) {
      const parsed = parseAppCommand(JSON.stringify({ type, reason: "no_terminal" }));
      expect(parsed.ok).toBe(false);
    }
  });

  it("rejette un JSON invalide et une commande sans type", () => {
    expect(parseAppCommand("pas du json").ok).toBe(false);
    expect(parseAppCommand(JSON.stringify({ reason: "x" })).ok).toBe(false);
  });
});
