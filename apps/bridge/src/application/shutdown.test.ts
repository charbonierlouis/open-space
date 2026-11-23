import { describe, expect, it, vi } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

describe("Shutdown", () => {
  it("interrompt toutes les sessions et refuse les nouvelles affectations", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.core.assignTask.execute(assignCommand({ taskId: "t2", spec: { agentId: "a2" } }));
    const done = h.core.shutdown.execute(5000);
    for (const launch of h.launcher.launches) launch.end();
    await done;

    expect(h.publisher.ofKind("TaskFailed").map((e) => e.reason)).toEqual([
      "interrupted",
      "interrupted",
    ]);
    h.core.assignTask.execute(assignCommand({ taskId: "t3" }));
    expect(h.publisher.ofKind("TaskRejected")).toEqual([
      expect.objectContaining({ reason: "capacity_reached", message: "bridge en cours d'arrêt" }),
    ]);
  });

  it("attend la fin des boucles, puis annule sa minuterie", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    let finished = false;
    const done = h.core.shutdown.execute(5000).then(() => (finished = true));
    expect(h.scheduler.pendingDelays).toEqual([5000]);
    await Promise.resolve();
    expect(finished).toBe(false);
    h.launcher.launches[0]!.end();
    await done;
    expect(h.scheduler.pendingDelays).toEqual([]);
  });

  it("n'attend pas au-delà du délai si une boucle ne s'arrête pas", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const done = h.core.shutdown.execute(5000);
    await vi.waitFor(() => expect(h.scheduler.pendingDelays).toEqual([5000]));
    h.scheduler.fireAll();
    await done;
    expect(h.core.runningCount).toBe(1);
    h.launcher.launches[0]!.end();
  });
});
