import { CLAUDE_LOGIN_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { supportsClaudeLogin, toClaudeLoginFailure } from "./claude-login";

describe("toClaudeLoginFailure (#216) : valeur non fiable du bridge → raison connue", () => {
  it("garde les deux raisons du protocole", () => {
    expect(toClaudeLoginFailure("binary_not_found")).toBe("binary_not_found");
    expect(toClaudeLoginFailure("no_terminal")).toBe("no_terminal");
  });

  it("toute autre valeur est lue no_terminal : l'instruction manuelle reste valable", () => {
    expect(toClaudeLoginFailure("spawn ENOENT")).toBe("no_terminal");
    expect(toClaudeLoginFailure(undefined)).toBe("no_terminal");
    expect(toClaudeLoginFailure(42)).toBe("no_terminal");
  });
});

describe("supportsClaudeLogin (#216)", () => {
  it("exige la version négociée du protocole v25", () => {
    expect(CLAUDE_LOGIN_PROTOCOL_VERSION).toBe(25);
    expect(supportsClaudeLogin(25)).toBe(true);
    expect(supportsClaudeLogin(26)).toBe(true);
    expect(supportsClaudeLogin(24)).toBe(false);
    expect(supportsClaudeLogin(12)).toBe(false);
    expect(supportsClaudeLogin(null)).toBe(false);
  });
});
