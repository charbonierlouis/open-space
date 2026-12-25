import { describe, expect, it } from "vitest";
import { PAUSE_TIMEOUT_MS } from "./pause-task";
import { assignCommand, createHarness, settle, startBrowserTask } from "../testing/session-harness";

const T1 = { taskId: "t1", attemptId: "at1" };
const USAGE = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.1,
  durationMs: 1,
  numTurns: 1,
};
const { spec: SPEC } = assignCommand();
const resumeCommand = (over: Record<string, unknown> = {}) => ({ ...T1, spec: SPEC, ...over });

function start(options: Parameters<typeof createHarness>[0] = {}) {
  const h = createHarness(options);
  h.core.assignTask.execute(assignCommand());
  const launch = h.launcher.launches[0]!;
  launch.callbacks.conversationStarted?.("conv-1");
  h.publisher.events.length = 0;
  return { h, launch };
}

/** Met la tâche `t1` en pause jusqu'au bout : le moteur interrompu rend un échec, puis s'arrête. */
async function paused(options: Parameters<typeof createHarness>[0] = {}) {
  const { h, launch } = start(options);
  expect(h.core.pauseTask.execute(T1)).toBeNull();
  launch.push({ kind: "failed", reason: "execution_error", message: "interrompu", usage: USAGE });
  await settle();
  return { h, launch };
}

describe("PauseTask (#422)", () => {
  it("interrompt le moteur, puis annonce la pause une fois la session arrêtée, sans échec", async () => {
    const { h, launch } = start({ maxConcurrentAgents: 1 });
    expect(h.core.pauseTask.execute(T1)).toBeNull();
    expect(launch.interrupts).toBe(1);
    expect(h.publisher.events).toEqual([]);
    // Tant que le moteur tourne, la place est prise.
    expect(h.core.activeCount).toBe(1);

    launch.push({ kind: "failed", reason: "execution_error", message: "interrompu" });
    await settle();
    expect(h.publisher.events).toEqual([
      { kind: "TaskPaused", ...T1, agentId: "a1" },
      { kind: "AgentActivityChanged", agentId: "a1", taskId: "t1", activity: "idle" },
    ]);
    expect(h.core.activeCount).toBe(0);
    expect(h.core.runningCount).toBe(0);
    expect(h.core.pausedCount).toBe(1);
    expect(launch.closed).toBe(1);
  });

  it("libère la place, mais l'agent et la tâche restent pris", async () => {
    const { h } = await paused({ maxConcurrentAgents: 1 });
    h.core.assignTask.execute(assignCommand({ taskId: "t2" }));
    h.core.assignTask.execute(assignCommand({ spec: { agentId: "a2" } }));
    expect(h.publisher.ofKind("TaskRejected").map((e) => e.reason)).toEqual([
      "agent_busy",
      "task_already_running",
    ]);
    h.core.assignTask.execute(assignCommand({ taskId: "t3", spec: { agentId: "a2" } }));
    expect(h.publisher.ofKind("TaskStarted").map((e) => e.taskId)).toEqual(["t3"]);
  });

  it("double pause : sans effet pendant la mise en pause, puis l'état est rappelé à l'émetteur", async () => {
    const { h, launch } = start();
    h.core.pauseTask.execute(T1);
    expect(h.core.pauseTask.execute(T1)).toBeNull();
    expect(launch.interrupts).toBe(1);
    launch.end();
    await settle();
    expect(h.core.pauseTask.execute(T1)).toEqual({ kind: "TaskPaused", ...T1, agentId: "a1" });
    expect(h.publisher.ofKind("TaskPaused")).toHaveLength(1);
  });

  it("refuse une tâche sans session et une autre tentative", () => {
    const { h, launch } = start();
    expect(h.core.pauseTask.execute({ taskId: "t9", attemptId: "x" })).toEqual({
      kind: "TaskControlRejected",
      command: "pause",
      taskId: "t9",
      attemptId: "x",
      reason: "task_finished",
    });
    expect(h.core.pauseTask.execute({ ...T1, attemptId: "at0" })).toMatchObject({
      reason: "attempt_mismatch",
    });
    expect(launch.interrupts).toBe(0);
  });

  it("annule la demande d'autorisation en attente et refuse tout outil pendant la mise en pause", async () => {
    const { h, launch } = start();
    const verdict = launch.callbacks.askPermission(
      { tool: "Bash", input: { command: "rm x" }, toolUseId: "tu1" },
      new AbortController().signal,
    );
    h.core.pauseTask.execute(T1);
    expect((await verdict).behavior).toBe("deny");
    expect(h.publisher.ofKind("PermissionResolved").map((e) => e.outcome)).toEqual(["cancelled"]);
    // `Read` est pourtant autorisé sans demande à cet agent.
    const call = { tool: "Read", input: { file_path: "a.ts" } };
    expect((await launch.callbacks.guard(call)).decision).toBe("deny");
    const asked = await launch.callbacks.askPermission(
      { ...call, toolUseId: "tu2" },
      new AbortController().signal,
    );
    expect(asked.behavior).toBe("deny");
    expect(h.publisher.ofKind("PermissionRequested")).toHaveLength(1);
  });

  it("ferme le navigateur de l'agent ; la reprise en ouvre un neuf", async () => {
    const h = createHarness();
    const { launch, run } = startBrowserTask(h);
    await run("navigate", { url: "https://example.com" });
    h.core.pauseTask.execute(T1);
    launch.end();
    await settle();
    expect(h.publisher.ofKind("BrowserStateChanged").at(-1)).toMatchObject({ state: "idle" });
    expect((await run("snapshot")).ok).toBe(false);
  });

  it("la tâche qui se termine avant l'arrêt est terminée, pas en pause", async () => {
    const { h, launch } = start();
    h.core.pauseTask.execute(T1);
    launch.push({ kind: "completed", result: "ok", usage: USAGE });
    await settle();
    expect(h.publisher.ofKind("TaskCompleted")).toHaveLength(1);
    expect(h.publisher.ofKind("TaskPaused")).toEqual([]);
    expect(h.core.pausedCount).toBe(0);
  });

  it("force l'arrêt d'un moteur qui ne répond pas à l'interruption", () => {
    const { h, launch } = start();
    h.core.pauseTask.execute(T1);
    expect(h.scheduler.pendingDelays).toContain(PAUSE_TIMEOUT_MS);
    expect(launch.signal.aborted).toBe(false);
    h.scheduler.fireAll();
    expect(launch.signal.aborted).toBe(true);
  });

  it("« Abandonner » : la tâche en pause finit interrompue, l'agent est libre", async () => {
    const { h } = await paused();
    h.publisher.events.length = 0;
    h.core.interruptAgent.execute("a1");
    expect(h.publisher.labels()).toEqual(["TaskFailed:interrupted", "activity:idle"]);
    expect(h.core.pausedCount).toBe(0);
    h.core.assignTask.execute(assignCommand({ taskId: "t2" }));
    expect(h.publisher.ofKind("TaskStarted")).toHaveLength(1);
  });

  it("interrompre pendant la mise en pause l'emporte sur la pause", async () => {
    const { h, launch } = start();
    h.core.pauseTask.execute(T1);
    h.core.interruptAgent.execute("a1");
    launch.end();
    await settle();
    expect(h.publisher.labels()).toEqual(["TaskFailed:interrupted", "activity:idle"]);
    expect(h.core.pausedCount).toBe(0);
  });

  it("arrêt du bridge : la tâche en pause finit interrompue, jamais reprise en silence", async () => {
    const { h } = await paused();
    await h.core.shutdown.execute();
    expect(h.publisher.ofKind("TaskFailed").map((e) => e.reason)).toEqual(["interrupted"]);
  });

  it("figure dans l'instantané d'une connexion tardive, hors des sessions en cours", async () => {
    const { h } = await paused();
    h.publisher.events.length = 0;
    h.core.snapshotSessions.execute(h.publisher);
    expect(h.publisher.events).toMatchObject([
      { kind: "SessionsSnapshot", running: [], paused: [{ ...T1, agentId: "a1" }], finished: [] },
    ]);
  });
});

describe("ResumeTask (#422)", () => {
  it("relance la même conversation et demande de vérifier l'action coupée", async () => {
    const { h } = await paused();
    h.publisher.events.length = 0;
    expect(h.core.resumeTask.execute(resumeCommand())).toBeNull();
    const launch = h.launcher.launches[1]!;
    expect(launch.request).toMatchObject({ resume: "conv-1", cwd: "/ws/projet", stepKind: "work" });
    expect(launch.request.prompt).toMatch(/pause/);
    expect(launch.request.prompt).toMatch(/vérifie/);
    expect(h.publisher.events).toEqual([
      { kind: "TaskResumed", ...T1, agentId: "a1" },
      { kind: "AgentActivityChanged", agentId: "a1", taskId: "t1", activity: "thinking" },
    ]);
    launch.push({ kind: "completed", result: "fini", usage: USAGE });
    await settle();
    // Consommation d'avant et d'après la pause.
    expect(h.publisher.ofKind("TaskCompleted")).toMatchObject([
      { ...T1, result: "fini", usage: { inputTokens: 2, numTurns: 2, costUsd: 0.2 } },
    ]);
  });

  it("applique les droits ACTUELS : un droit retiré pendant la pause est refusé", async () => {
    const { h } = await paused();
    h.core.resumeTask.execute(
      resumeCommand({ spec: { ...SPEC, allowedTools: [], requestableTools: [] } }),
    );
    const { callbacks } = h.launcher.launches[1]!;
    const decision = await callbacks.guard({ tool: "Read", input: { file_path: "a.ts" } });
    expect(decision.decision).toBe("deny");
  });

  it("« Toujours autoriser » ne survit pas à la pause", async () => {
    const { h, launch } = start();
    const call = { tool: "Bash", input: { command: "ls" } };
    const ask = (l: typeof launch, id: string) =>
      l.callbacks.askPermission({ ...call, toolUseId: id }, new AbortController().signal);
    const first = ask(launch, "tu1");
    const { requestId } = h.publisher.ofKind("PermissionRequested")[0]!;
    h.core.respondToPermission.execute(requestId, true, undefined, true);
    await first;
    expect((await launch.callbacks.guard(call)).decision).not.toBe("ask");

    h.core.pauseTask.execute(T1);
    launch.end();
    await settle();
    h.core.resumeTask.execute(resumeCommand());
    expect((await h.launcher.launches[1]!.callbacks.guard(call)).decision).toBe("ask");
  });

  it("sans place : refusée, la tâche reste en pause et reprend plus tard", async () => {
    const { h } = await paused({ maxConcurrentAgents: 1 });
    h.core.assignTask.execute(assignCommand({ taskId: "t2", spec: { agentId: "a2" } }));
    expect(h.core.resumeTask.execute(resumeCommand())).toMatchObject({
      kind: "TaskControlRejected",
      command: "resume",
      reason: "capacity_reached",
    });
    expect(h.core.pausedCount).toBe(1);
    h.launcher.launches[1]!.push({ kind: "completed", result: "ok", usage: USAGE });
    await settle();
    expect(h.core.resumeTask.execute(resumeCommand())).toBeNull();
    expect(h.core.pausedCount).toBe(0);
  });

  it("pause avant tout échange : la tâche repart de sa consigne d'origine", async () => {
    const h = createHarness();
    h.core.assignTask.execute(assignCommand({ prompt: "Corrige le bouton" }));
    h.core.pauseTask.execute(T1);
    h.launcher.launches[0]!.end();
    await settle();
    h.core.resumeTask.execute(resumeCommand());
    const { request } = h.launcher.launches[1]!;
    expect(request.prompt).toBe("Corrige le bouton");
    expect(request).not.toHaveProperty("resume");
  });

  it("deux pauses de suite gardent la conversation", async () => {
    const { h } = await paused();
    h.core.resumeTask.execute(resumeCommand());
    h.core.pauseTask.execute(T1);
    h.launcher.launches[1]!.end();
    await settle();
    h.core.resumeTask.execute(resumeCommand());
    expect(h.launcher.launches[2]!.request.resume).toBe("conv-1");
  });

  it("transmet à la reprise les messages non lus, écrits avant ou pendant la pause", async () => {
    const { h, launch } = start();
    const send = (messageId: string, text: string) =>
      h.core.sendTaskMessage.execute({ ...T1, messageId, text });
    send("lu", "a");
    launch.push({ kind: "message_read", messageId: "lu" });
    await settle();
    send("avant", "b");
    h.core.pauseTask.execute(T1);
    expect(send("pendant", "c")).toBeNull();
    launch.end();
    await settle();
    expect(send("en-pause", "d")).toBeNull();
    // Rien de plus n'est parti vers la session interrompue.
    expect(launch.sent.map((m) => m.messageId)).toEqual(["lu", "avant"]);
    expect(h.publisher.ofKind("TaskMessageSent")).toHaveLength(4);

    h.core.resumeTask.execute(resumeCommand());
    expect(h.launcher.launches[1]!.sent).toEqual([
      { messageId: "avant", text: "b" },
      { messageId: "pendant", text: "c" },
      { messageId: "en-pause", text: "d" },
    ]);
  });

  it("garde les livrables et le verdict d'avant la pause", async () => {
    const h = createHarness();
    h.fs.addFile("/ws/projet/rapport.md");
    h.core.assignTask.execute(assignCommand({ stepKind: "check" }));
    const { callbacks } = h.launcher.launches[0]!;
    expect(callbacks.declareDeliverable({ path: "rapport.md" })).toEqual({ accepted: true });
    expect(callbacks.recordVerdict({ verdict: "ok", comment: "tout passe" })).toEqual({
      accepted: true,
    });
    h.core.pauseTask.execute(T1);
    h.launcher.launches[0]!.end();
    await settle();
    h.core.resumeTask.execute(resumeCommand());
    h.launcher.launches[1]!.push({ kind: "completed", result: "ok", usage: USAGE });
    await settle();
    const [done] = h.publisher.ofKind("TaskCompleted");
    expect(done!.verdict).toMatchObject({ verdict: "ok" });
    expect(done!.deliverables).toHaveLength(1);
  });

  it.each([
    ["tâche inconnue", { taskId: "t9" }, "task_finished"],
    ["autre tentative", { attemptId: "at0" }, "attempt_mismatch"],
    ["autre agent", { spec: { ...SPEC, agentId: "a2" } }, "agent_mismatch"],
    [
      "projet du bureau changé",
      { spec: { ...SPEC, workingDirectory: "autre" } },
      "project_changed",
    ],
    ["dossier disparu", { spec: { ...SPEC, workingDirectory: "../x" } }, "project_changed"],
  ])("refuse sans perdre la pause : %s", async (_, over, reason) => {
    const { h } = await paused();
    expect(h.core.resumeTask.execute(resumeCommand(over))).toMatchObject({ reason });
    expect(h.core.pausedCount).toBe(1);
    expect(h.launcher.launches).toHaveLength(1);
  });

  it("refuse une tâche qui travaille", () => {
    const { h } = start();
    expect(h.core.resumeTask.execute(resumeCommand())).toMatchObject({ reason: "not_paused" });
  });

  it("conversation introuvable à la reprise : la tâche échoue avec sa cause", async () => {
    const { h } = await paused();
    h.core.resumeTask.execute(resumeCommand());
    h.launcher.launches[1]!.push({
      kind: "failed",
      reason: "execution_error",
      message: "No conversation found",
    });
    await settle();
    expect(h.publisher.ofKind("TaskFailed")).toMatchObject([{ reason: "execution_error" }]);
  });
});
