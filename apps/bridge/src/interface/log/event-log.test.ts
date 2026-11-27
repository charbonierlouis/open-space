import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { formatEventLog } from "./event-log";

const usage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 1,
  numTurns: 1,
};

describe("formatEventLog — bridge.snapshot", () => {
  it("résume les effectifs sans contenu sensible (ni détail, ni résultat, ni message)", () => {
    const event: BridgeEvent = {
      type: "bridge.snapshot",
      capacity: 3,
      running: [
        {
          taskId: "t1",
          agentId: "a1",
          attemptId: "att",
          activity: "running_command",
          detail: "Exécute : cat ~/.ssh/id_rsa",
        },
      ],
      finished: [
        {
          type: "task.completed",
          taskId: "t0",
          agentId: "a2",
          attemptId: "old",
          result: "SECRET-RESULTAT",
          truncated: false,
          usage,
        },
        {
          type: "task.failed",
          taskId: "t8",
          agentId: "a3",
          attemptId: "old2",
          reason: "interrupted",
          message: "SECRET-MESSAGE",
        },
      ],
    };
    const line = formatEventLog(event);
    expect(line).toBe("[bridge] snapshot : 1 en cours (capacité 3), 2 fin(s) récente(s)");
    expect(line).not.toMatch(/SECRET|ssh/);
  });
});

describe("formatEventLog : bridge.paired", () => {
  it("n'écrit jamais le token dans le journal", () => {
    expect(formatEventLog({ type: "bridge.paired", token: "secret-token" })).toBeNull();
  });
});
