import { describe, expect, it, vi } from "vitest";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";

/** Instantané des sessions pour une destination vierge. */
function snapshotOf(h: ReturnType<typeof createHarness>) {
  const to = new RecordingEventPublisher();
  h.core.snapshotSessions.execute(to);
  return to.events;
}

describe("SnapshotSessions", () => {
  it("sans session : capacité du bridge, rien en cours, aucune fin", () => {
    const h = createHarness({ maxConcurrentAgents: 2 });
    expect(snapshotOf(h)).toEqual([
      { kind: "SessionsSnapshot", capacity: 2, running: [], paused: [], finished: [] },
    ]);
  });

  it("n'écrit qu'à la destination donnée, jamais au publieur global", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const before = h.publisher.events.length;
    snapshotOf(h);
    expect(h.publisher.events).toHaveLength(before);
  });

  it("running : session démarrée avec attemptId et activité thinking par défaut", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ attemptId: "att-9" }));
    expect(snapshotOf(h)).toEqual([
      {
        kind: "SessionsSnapshot",
        capacity: 3,
        running: [{ taskId: "t1", agentId: "a1", attemptId: "att-9", activity: "thinking" }],
        paused: [],
        finished: [],
      },
    ]);
  });

  it("running : dernière activité et dernier détail de la session", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    h.launcher.launches[0]!.push({
      kind: "tool_use",
      toolUseId: "u1",
      tool: "Read",
      input: { file_path: "src/a.ts" },
    });
    await vi.waitFor(() => expect(h.publisher.ofKind("ToolUsed")).toHaveLength(1));
    const [snapshot] = snapshotOf(h);
    expect(snapshot).toMatchObject({
      running: [{ taskId: "t1", activity: "reading", detail: "Lit src/a.ts" }],
    });
  });

  it("running : l'activité revient à thinking après les résultats d'outil, sans ancien détail", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    launch.push({ kind: "tool_use", toolUseId: "u1", tool: "Read", input: { file_path: "a" } });
    launch.push({
      kind: "tool_results",
      results: [{ toolUseId: "u1", isError: false, content: "x" }],
    });
    await vi.waitFor(() => expect(h.publisher.ofKind("ToolResultReceived")).toHaveLength(1));
    const [snapshot] = snapshotOf(h);
    expect(snapshot).toMatchObject({ running: [{ activity: "thinking" }] });
    expect(snapshot).not.toMatchObject({ running: [{ detail: expect.anything() }] });
  });

  it("running : une session en attente de permission est waiting_permission", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand());
    const launch = h.launcher.launches[0]!;
    void launch.callbacks.askPermission(
      { tool: "Bash", input: { command: "ls" }, toolUseId: "u1" },
      launch.signal,
    );
    const [snapshot] = snapshotOf(h);
    expect(snapshot).toMatchObject({ running: [{ taskId: "t1", activity: "waiting_permission" }] });
  });

  it("running : au plus capacity entrées, une par agent", () => {
    const h = createHarness({ maxConcurrentAgents: 2 });
    h.core.assignTask.execute(assignCommand({ taskId: "t1", attemptId: "x1" }));
    h.core.assignTask.execute(
      assignCommand({ taskId: "t2", attemptId: "x2", spec: { agentId: "a2" } }),
    );
    h.core.assignTask.execute(
      assignCommand({ taskId: "t3", attemptId: "x3", spec: { agentId: "a3" } }),
    );
    const [snapshot] = snapshotOf(h);
    expect(snapshot).toMatchObject({
      capacity: 2,
      running: [{ agentId: "a1" }, { agentId: "a2" }],
    });
  });

  it("une session terminée n'est plus en cours : sa fin figure dans finished avec son attemptId", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ attemptId: "att-1" }));
    h.launcher.launches[0]!.push({
      kind: "failed",
      reason: "max_turns",
      message: "trop de tours",
    });
    await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    expect(snapshotOf(h)).toEqual([
      {
        kind: "SessionsSnapshot",
        capacity: 3,
        running: [],
        paused: [],
        finished: [
          {
            kind: "TaskFailed",
            taskId: "t1",
            agentId: "a1",
            attemptId: "att-1",
            reason: "max_turns",
            message: "trop de tours",
          },
        ],
      },
    ]);
  });

  it("une interruption est journalisée comme fin en échec", () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ attemptId: "att-1" }));
    h.core.interruptAgent.execute("a1");
    const [snapshot] = snapshotOf(h);
    expect(snapshot).toMatchObject({
      running: [],
      finished: [{ kind: "TaskFailed", reason: "interrupted", attemptId: "att-1" }],
    });
  });

  it("finished : de la plus ancienne à la plus récente, expirées purgées (horloge simulée)", async () => {
    const h = createHarness({ maxConcurrentAgents: 1 });
    for (const n of [1, 2]) {
      h.core.assignTask.execute(assignCommand({ taskId: `t${n}`, attemptId: `at${n}` }));
      h.launcher.launches[n - 1]!.push({ kind: "failed", reason: "execution_error", message: "m" });
      await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
      h.clock.advance(40 * 60_000);
    }
    // t1 a 80 min (expirée), t2 en a 40.
    const [snapshot] = snapshotOf(h);
    expect(snapshot).toMatchObject({ finished: [{ taskId: "t2", attemptId: "at2" }] });
  });

  it("finished : 21 fins donnent les 20 plus récentes, dans l'ordre", async () => {
    const h = createHarness({ maxConcurrentAgents: 1 });
    for (let n = 1; n <= 21; n++) {
      h.core.assignTask.execute(assignCommand({ taskId: `t${n}`, attemptId: `at${n}` }));
      h.launcher.launches[n - 1]!.push({ kind: "failed", reason: "execution_error", message: "m" });
      await vi.waitFor(() => expect(h.core.activeCount).toBe(0));
    }
    const [snapshot] = snapshotOf(h);
    const attempts = (snapshot as { finished: { attemptId: string }[] }).finished.map(
      (f) => f.attemptId,
    );
    expect(attempts).toHaveLength(20);
    expect(attempts[0]).toBe("at2");
    expect(attempts[19]).toBe("at21");
  });
});
