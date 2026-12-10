import { describe, expect, it } from "vitest";
import { toBridgeEvent } from "./event-mapper";

describe("toBridgeEvent — utilisation de Claude (#15)", () => {
  it("ClaudeUsageChanged devient claude.usage, état recopié", () => {
    const usage = {
      status: "available",
      observedAt: 10,
      session: { percent: 40, resetsAt: 20, level: "normal" },
    } as const;
    expect(toBridgeEvent({ kind: "ClaudeUsageChanged", usage })).toEqual({
      type: "claude.usage",
      usage,
    });
  });

  it("TaskFailed usage_limit garde sa raison (la conversion dépend de la connexion)", () => {
    expect(
      toBridgeEvent({
        kind: "TaskFailed",
        taskId: "t",
        agentId: "a",
        attemptId: "x",
        reason: "usage_limit",
        message: "m",
      }),
    ).toMatchObject({ type: "task.failed", reason: "usage_limit" });
  });
});
