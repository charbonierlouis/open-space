import { describe, expect, it, vi } from "vitest";
import { assignCommand, createHarness } from "../testing/session-harness";

describe("InterruptAgent", () => {
  it("termine la tâche : task.failed interrupted puis idle (sans tâche), moteur interrompu", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.core.interruptAgent.execute("a1");

    expect(h.publisher.events.slice(2)).toEqual([
      {
        kind: "TaskFailed",
        taskId: "t1",
        agentId: "a1",
        reason: "interrupted",
        message: "tâche interrompue",
      },
      { kind: "AgentActivityChanged", agentId: "a1", activity: "idle" },
    ]);
    expect(h.launcher.launches[0]!.signal.aborted).toBe(true);
    expect(h.core.activeCount).toBe(0);
  });

  it("refuse l'interruption d'un agent sans tâche", () => {
    const h = createHarness();
    h.core.interruptAgent.execute("a1");
    expect(h.publisher.events).toEqual([{ kind: "InterruptRejected", agentId: "a1" }]);
  });

  it("refuse l'interruption d'une tâche déjà terminée", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({ kind: "failed", reason: "execution_error", message: "x" });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    h.core.interruptAgent.execute("a1");
    expect(h.publisher.events.at(-1)).toEqual({ kind: "InterruptRejected", agentId: "a1" });
  });

  it("l'agent reste occupé (et compte dans la capacité) tant que le moteur n'est pas arrêté", async () => {
    const h = createHarness({ maxConcurrentAgents: 1 });
    h.core.assignTask.execute(assignCommand());
    h.core.interruptAgent.execute("a1");

    h.core.assignTask.execute(assignCommand({ taskId: "t2" }));
    h.core.assignTask.execute(assignCommand({ taskId: "t3", spec: { agentId: "a2" } }));
    expect(h.publisher.ofKind("TaskRejected").map((e) => e.reason)).toEqual([
      "agent_busy",
      "capacity_reached",
    ]);

    h.launcher.launches[0]!.end();
    await vi.waitFor(() => expect(h.core.runningCount).toBe(0));
    h.core.assignTask.execute(assignCommand({ taskId: "t4" }));
    expect(h.publisher.ofKind("TaskStarted").map((e) => e.taskId)).toEqual(["t1", "t4"]);
  });

  it("un moteur qui répond encore après l'interruption ne produit aucun second événement final", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.core.interruptAgent.execute("a1");
    h.launcher.launches[0]!.push({
      kind: "completed",
      result: "tard",
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUsd: 0,
        durationMs: 0,
        numTurns: 0,
      },
    });
    await vi.waitFor(() => expect(h.core.runningCount).toBe(0));
    expect(h.publisher.labels().filter((l) => l.startsWith("Task") && l !== "TaskStarted")).toEqual(
      ["TaskFailed:interrupted"],
    );
  });
});
