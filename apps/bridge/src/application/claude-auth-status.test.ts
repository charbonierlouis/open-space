import { describe, expect, it } from "vitest";
import { FakeLogger } from "../testing/fake-logger";
import { CheckClaudeSignIn } from "./check-claude-sign-in";
import { ClaudeAuthStatus } from "./claude-auth-status";
import type { AccountRow, ClaudeAccountProbe } from "./ports/claude-account-probe";

const expired: AccountRow = { tokenSource: "claude.ai", apiProvider: "firstParty" };
const renewed: AccountRow = { ...expired, hasEmail: true };

function setup(initial: AccountRow | Error) {
  let account: AccountRow | Error = initial;
  const probe: ClaudeAccountProbe = {
    readAccount: () =>
      account instanceof Error ? Promise.reject(account) : Promise.resolve(account),
  };
  const logger = new FakeLogger();
  const status = new ClaudeAuthStatus(probe, logger);
  const check = new CheckClaudeSignIn(probe, logger, status);
  return { status, check, setAccount: (next: AccountRow | Error) => (account = next) };
}

describe("CheckClaudeSignIn avec authentification refusée (#216)", () => {
  it("jeton expiré : échec not_signed_in puis check = signed_out ; compte changé : subscription", async () => {
    const { status, check, setAccount } = setup(expired);
    expect(await check.execute()).toBe("subscription");
    await status.rejected();
    expect(await check.execute()).toBe("signed_out");
    expect(await check.execute()).toBe("signed_out");
    setAccount(renewed); // /login a renouvelé le compte
    expect(await check.execute()).toBe("subscription");
    // le refus ne revient pas de lui-même
    setAccount(expired);
    expect(await check.execute()).toBe("subscription");
  });

  it("une session réussie lève le refus", async () => {
    const { status, check } = setup(expired);
    await status.rejected();
    expect(await check.execute()).toBe("signed_out");
    status.accepted();
    expect(await check.execute()).toBe("subscription");
  });

  it("sans refus retenu : comportement inchangé", async () => {
    const { check } = setup({ apiProvider: "firstParty" });
    expect(await check.execute()).toBe("signed_out");
  });

  it("compte illisible au refus : l'échec n'est pas propagé, le refus tient jusqu'à un compte lisible", async () => {
    const { status, check, setAccount } = setup(new Error("boom"));
    await expect(status.rejected()).resolves.toBeUndefined();
    setAccount(expired);
    expect(await check.execute()).toBe("subscription");
  });
});
