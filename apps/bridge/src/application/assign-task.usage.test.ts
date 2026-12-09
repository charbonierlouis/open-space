import { describe, expect, it, vi } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

describe("AssignTask : limite d'utilisation de Claude (#15)", () => {
  it("un message rate_limit met à jour l'utilisation et la diffuse, sans finir la tâche", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({
      kind: "rate_limit",
      readings: [{ limit: "five_hour", utilization: 0.85, resetsAt: 2_000_000 }],
    });
    await vi.waitFor(() => expect(h.publisher.ofKind("ClaudeUsageChanged")).toHaveLength(1));
    expect(h.publisher.ofKind("ClaudeUsageChanged")[0]?.usage).toMatchObject({
      status: "available",
      session: { percent: 85, resetsAt: 2_000_000_000, level: "near_limit" },
    });
    expect(h.core.activeCount).toBe(1);
    expect(h.publisher.ofKind("TaskFailed")).toHaveLength(0);
  });

  it("une coupure par la limite : claude.usage limit_reached d'abord, puis TaskFailed usage_limit", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    launch.push({
      kind: "rate_limit",
      readings: [{ limit: "five_hour", status: "rejected", resetsAt: 5_000 }],
    });
    launch.push({
      kind: "failed",
      reason: "usage_limit",
      message: "limite d'utilisation atteinte",
    });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    const labels = h.publisher.labels();
    expect(labels.indexOf("ClaudeUsageChanged")).toBeGreaterThan(-1);
    expect(labels.indexOf("ClaudeUsageChanged")).toBeLessThan(
      labels.indexOf("TaskFailed:usage_limit"),
    );
    expect(h.publisher.ofKind("ClaudeUsageChanged")[0]?.usage).toMatchObject({
      session: { level: "limit_reached", resetsAt: 5_000_000 },
    });
  });
});
