import { describe, expect, it } from "vitest";
import { FinishedTaskLog } from "../domain/sessions/finished-task-log";
import { SessionPool } from "../domain/sessions/session-pool";
import { FakeClaudeAuthHealth } from "../testing/fake-claude-auth-health";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { FinishSession } from "./finish-session";
import { PendingPermissionDesk } from "./pending-permission-desk";

const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 5,
  numTurns: 1,
};

function setup() {
  const pool = new SessionPool(3);
  const authHealth = new FakeClaudeAuthHealth();
  const finish = new FinishSession(
    pool,
    new PendingPermissionDesk(),
    new RecordingEventPublisher(),
    new FinishedTaskLog({ now: () => 0, maxEntries: 10, retentionMs: 1000 }),
    undefined,
    undefined,
    undefined,
    authHealth,
  );
  const session = () =>
    pool.start("t1", "at1", {
      agentId: "a1",
      systemPrompt: "x",
      model: "",
      allowedTools: [],
      toolApproval: "ask_always",
      workingDirectory: "projet",
    });
  return { finish, authHealth, session };
}

describe("FinishSession : authentification retenue (#216)", () => {
  it("échec not_signed_in : refus signalé", () => {
    const { finish, authHealth, session } = setup();
    finish.fail(session(), "not_signed_in", "Claude n'est pas connecté sur cet ordinateur");
    expect(authHealth.rejections).toBe(1);
    expect(authHealth.acceptances).toBe(0);
  });

  it("tâche réussie : succès signalé", () => {
    const { finish, authHealth, session } = setup();
    finish.complete(session(), "fini", usage);
    expect(authHealth.acceptances).toBe(1);
    expect(authHealth.rejections).toBe(0);
  });

  it("autre échec : rien n'est signalé", () => {
    const { finish, authHealth, session } = setup();
    finish.fail(session(), "execution_error", "réseau");
    expect(authHealth.rejections + authHealth.acceptances).toBe(0);
  });

  it("session déjà terminée : rien n'est signalé deux fois", () => {
    const { finish, authHealth, session } = setup();
    const s = session();
    finish.fail(s, "not_signed_in", "x");
    finish.fail(s, "not_signed_in", "x");
    expect(authHealth.rejections).toBe(1);
  });
});
