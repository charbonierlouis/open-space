import { CLAUDE_LOGIN_PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { supportsClaudeLogin } from "./claude-login-support";

describe("supportsClaudeLogin (#216)", () => {
  it("à partir de CLAUDE_LOGIN_PROTOCOL_VERSION seulement", () => {
    expect(supportsClaudeLogin(CLAUDE_LOGIN_PROTOCOL_VERSION)).toBe(true);
    expect(supportsClaudeLogin(CLAUDE_LOGIN_PROTOCOL_VERSION + 1)).toBe(true);
    expect(supportsClaudeLogin(CLAUDE_LOGIN_PROTOCOL_VERSION - 1)).toBe(false);
    expect(supportsClaudeLogin(12)).toBe(false);
  });
});
