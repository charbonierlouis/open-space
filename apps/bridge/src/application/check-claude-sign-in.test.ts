import { describe, expect, it } from "vitest";
import { CheckClaudeSignIn } from "./check-claude-sign-in";
import type { AccountRow, ClaudeAccountProbe } from "./ports/claude-account-probe";
import type { Logger } from "./ports/logger";

function setup(script: Array<AccountRow | Error>) {
  const errors: Array<[string, unknown]> = [];
  const logger: Logger = { info: () => {}, error: (m, c) => errors.push([m, c]) };
  let calls = 0;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let gated = false;
  const probe: ClaudeAccountProbe = {
    readAccount: async () => {
      const next = script[Math.min(calls, script.length - 1)]!;
      calls += 1;
      if (gated) await gate;
      if (next instanceof Error) throw next;
      return next;
    },
  };
  return {
    errors,
    calls: () => calls,
    hold: () => (gated = true),
    release: () => release?.(),
    check: new CheckClaudeSignIn(probe, logger),
  };
}

describe("CheckClaudeSignIn (#157)", () => {
  it("abonnement présent : subscription", async () => {
    const { check } = setup([{ tokenSource: "claude.ai", apiProvider: "firstParty" }]);
    expect(await check.execute()).toBe("subscription");
  });

  it("session absente : signed_out (signalé avant toute tâche)", async () => {
    const { check } = setup([{ apiProvider: "firstParty" }]);
    expect(await check.execute()).toBe("signed_out");
  });

  it("clé API : api_key", async () => {
    const { check } = setup([{ apiKeySource: "ANTHROPIC_API_KEY" }]);
    expect(await check.execute()).toBe("api_key");
  });

  it("erreur (réseau, CLI absente, délai) : unknown, journalisé sans le détail, jamais levé", async () => {
    const { check, errors } = setup([new Error("jeton sk-ant-xyz refusé")]);
    expect(await check.execute()).toBe("unknown");
    expect(errors).toHaveLength(1);
    expect(errors[0]![0]).not.toContain("sk-ant");
    expect(errors[0]![1]).toBeUndefined();
  });

  it("un seul contrôle à la fois : les appels simultanés partagent la réponse", async () => {
    const s = setup([{ tokenSource: "claude.ai" }]);
    s.hold();
    const both = Promise.all([s.check.execute(), s.check.execute()]);
    s.release();
    expect(await both).toEqual(["subscription", "subscription"]);
    expect(s.calls()).toBe(1);
  });

  it("chaque nouveau contrôle relit le compte (reconnexion détectée)", async () => {
    const s = setup([{}, { tokenSource: "claude.ai" }]);
    expect(await s.check.execute()).toBe("signed_out");
    expect(await s.check.execute()).toBe("subscription");
  });
});
