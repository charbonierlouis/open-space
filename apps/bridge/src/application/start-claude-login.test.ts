import { describe, expect, it } from "vitest";
import { CLAUDE_LOGIN_COOLDOWN_MS } from "../domain/sessions/claude-login-throttle";
import { FakeClaudeLogin } from "../testing/fake-claude-login";
import { FakeClock } from "../testing/fake-clock";
import { FakeLogger } from "../testing/fake-logger";
import { ClaudeLoginError } from "./ports/claude-login";
import { StartClaudeLogin } from "./start-claude-login";

function setup() {
  const login = new FakeClaudeLogin();
  const clock = new FakeClock(1_000);
  const logger = new FakeLogger();
  return { login, clock, logger, start: new StartClaudeLogin({ login, clock, logger }) };
}

describe("StartClaudeLogin (#216)", () => {
  it("ouvre le terminal et répond started", async () => {
    const { login, start } = setup();
    expect(await start.execute()).toEqual({ type: "claude.login_started" });
    expect(login.starts).toBe(1);
  });

  it("binaire introuvable : login_failed binary_not_found", async () => {
    const { login, start } = setup();
    login.failure = new ClaudeLoginError("binary_not_found");
    expect(await start.execute()).toEqual({
      type: "claude.login_failed",
      reason: "binary_not_found",
    });
  });

  it("aucun terminal : login_failed no_terminal", async () => {
    const { login, start } = setup();
    login.failure = new ClaudeLoginError("no_terminal");
    expect(await start.execute()).toEqual({ type: "claude.login_failed", reason: "no_terminal" });
  });

  it("erreur inattendue : no_terminal, cause dans le journal seulement", async () => {
    const { login, start, logger } = setup();
    login.failure = new Error("EACCES C:\\secret\\claude.exe");
    const result = await start.execute();
    expect(result).toEqual({ type: "claude.login_failed", reason: "no_terminal" });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(logger.errors).toHaveLength(1);
  });

  it("une demande répétée de près ne rouvre pas de terminal et répond started", async () => {
    const { login, clock, start } = setup();
    await start.execute();
    clock.advance(CLAUDE_LOGIN_COOLDOWN_MS - 1);
    expect(await start.execute()).toEqual({ type: "claude.login_started" });
    expect(login.starts).toBe(1);
  });

  it("après le délai, un nouveau terminal s'ouvre", async () => {
    const { login, clock, start } = setup();
    await start.execute();
    clock.advance(CLAUDE_LOGIN_COOLDOWN_MS);
    await start.execute();
    expect(login.starts).toBe(2);
  });

  it("un échec ne bloque pas la nouvelle tentative (Réessayer)", async () => {
    const { login, start } = setup();
    login.failure = new ClaudeLoginError("no_terminal");
    await start.execute();
    login.failure = undefined;
    expect(await start.execute()).toEqual({ type: "claude.login_started" });
    expect(login.starts).toBe(2);
  });

  it("deux demandes simultanées n'ouvrent qu'un terminal", async () => {
    const { login, start } = setup();
    const [a, b] = await Promise.all([start.execute(), start.execute()]);
    expect(a).toEqual({ type: "claude.login_started" });
    expect(b).toEqual({ type: "claude.login_started" });
    expect(login.starts).toBe(1);
  });
});
