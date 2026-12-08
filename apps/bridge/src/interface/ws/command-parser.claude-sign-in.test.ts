import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

describe("claude.check (#163)", () => {
  it("traduit la demande, sans champ ; les champs superflus sont ignorés", () => {
    for (const raw of [{ type: "claude.check" }, { type: "claude.check", signIn: "signed_in" }]) {
      expect(parseAppCommand(JSON.stringify(raw))).toEqual({
        ok: true,
        command: { kind: "checkClaudeSignIn" },
      });
    }
  });
});
