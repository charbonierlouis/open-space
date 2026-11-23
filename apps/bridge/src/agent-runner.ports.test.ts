import type { CanUseTool, Options, Query } from "@anthropic-ai/claude-agent-sdk";
import { PERMISSION_TIMEOUT_MS, type BridgeEvent } from "@open-space/shared";
import { describe, expect, it } from "vitest";
import { AgentRunner, type QueryFn, type TaskAssignCommand } from "./agent-runner";
import { FakeClock } from "./testing/fake-clock";
import { FakeIdGenerator } from "./testing/fake-id-generator";
import { FakeLogger } from "./testing/fake-logger";
import { InMemoryWorkspaceFileSystem } from "./application/testing/in-memory-workspace-file-system";
import { ManualScheduler } from "./testing/manual-scheduler";

const assign: TaskAssignCommand = {
  type: "task.assign",
  taskId: "t1",
  agent: {
    id: "a1",
    name: "Ada",
    systemPrompt: "",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    model: "",
  },
  workingDirectory: "projet",
  prompt: "go",
};

/** Faux `query()` qui ne produit rien tant qu'on ne l'arrête pas. */
function setup(emit?: (e: BridgeEvent) => void) {
  const events: BridgeEvent[] = [];
  const calls: Array<{ options?: Options }> = [];
  const queryFn: QueryFn = (params) => {
    calls.push(params);
    const never = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) };
    return Object.assign(never, { close: () => {} }) as unknown as Query;
  };
  const fs = new InMemoryWorkspaceFileSystem().addDir("/ws/projet").addFile("/ws/projet/a.txt");
  const clock = new FakeClock(1_000);
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const runner = new AgentRunner({
    workspaceRoot: "/ws",
    maxConcurrentAgents: 1,
    emit: emit ?? ((e) => events.push(e)),
    queryFn,
    fs,
    clock,
    scheduler,
    ids: new FakeIdGenerator(),
    logger,
  });
  const ask = (tool: string, input: Record<string, unknown>): ReturnType<CanUseTool> =>
    calls[0]!.options!.canUseTool!(tool, input, {
      signal: new AbortController().signal,
      toolUseID: "u1",
      requestId: "sdk",
    });
  return { runner, events, calls, fs, clock, scheduler, logger, ask };
}

describe("AgentRunner : ports injectés", () => {
  it("résout le dossier de travail via le port WorkspaceFileSystem", () => {
    const { runner, events, calls } = setup();
    runner.assign(assign);
    expect(events.map((e) => e.type)).toEqual(["task.started", "agent.status"]);
    expect(calls[0]!.options!.cwd).toBe("/ws/projet");
  });

  it("refuse un dossier absent du système de fichiers injecté", () => {
    const { runner, events } = setup();
    runner.assign({ ...assign, workingDirectory: "absent" });
    expect(events).toEqual([expect.objectContaining({ reason: "invalid_working_directory" })]);
  });

  it("la demande de permission utilise IdGenerator, Clock et Scheduler", async () => {
    const { runner, events, calls, scheduler, ask } = setup();
    runner.assign(assign);
    const verdict = ask("Bash", { command: "ls" });
    const request = events.find((e) => e.type === "permission.request");
    expect(request).toMatchObject({ requestId: "req-1", expiresAt: 1_000 + PERMISSION_TIMEOUT_MS });
    expect(scheduler.pendingDelays).toEqual([PERMISSION_TIMEOUT_MS]);
    expect(calls).toHaveLength(1);

    scheduler.fireAll();
    await expect(verdict).resolves.toMatchObject({ behavior: "deny" });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "permission.resolved",
        requestId: "req-1",
        outcome: "timeout",
      }),
    );
  });

  it("annule la minuterie quand l'utilisateur répond", async () => {
    const { runner, scheduler, ask } = setup();
    runner.assign(assign);
    const verdict = ask("Bash", { command: "ls" });
    expect(runner.respond("req-1", true)).toBe(true);
    await expect(verdict).resolves.toMatchObject({ behavior: "allow" });
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("le hook PreToolUse confine via le système de fichiers injecté", async () => {
    const { runner, calls } = setup();
    runner.assign(assign);
    const hook = calls[0]!.options!.hooks!.PreToolUse![0]!.hooks[0]!;
    const result = await hook(
      {
        hook_event_name: "PreToolUse",
        tool_name: "Read",
        tool_input: { file_path: "/etc/passwd" },
      } as never,
      undefined,
      { signal: new AbortController().signal },
    );
    expect(result).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  });

  it("journalise via Logger un emit qui lève", () => {
    const { runner, logger } = setup(() => {
      throw new Error("socket fermée");
    });
    runner.assign(assign);
    expect(logger.errors[0]).toBe("Erreur lors de l'émission d'un événement : socket fermée");
  });

  it("le délai d'arrêt passe par le Scheduler", async () => {
    const { runner, scheduler } = setup();
    runner.assign(assign);
    const done = runner.shutdown(50);
    expect(scheduler.pendingDelays).toContain(50);
    scheduler.fireAll();
    await done;
  });
});
