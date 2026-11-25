import { describe, expect, it } from "vitest";
import type { TaskUsage } from "@open-space/shared/domain";
import { applyTaskLifecycleEvent, type TaskLifecycleEvent } from "./task-lifecycle";
import type { Task } from "./task";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 100,
  numTurns: 1,
};

const task = (override: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: "o1",
  agentId: "a1",
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

const running = task({ status: "in_progress" });
const ada = { id: "a1", officeId: "o1" };

describe("applyTaskLifecycleEvent", () => {
  it("applique task.started et produit l'entrée de journal", () => {
    const result = applyTaskLifecycleEvent(
      task(),
      { type: "started", taskId: "t1", agentId: "a1" },
      9,
      ada,
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { status: "in_progress", updatedAt: 9 },
        entry: { kind: "task.started", at: 9, taskId: "t1", agentId: "a1", officeId: "o1" },
      },
    });
  });

  it("applique task.completed", () => {
    const event: TaskLifecycleEvent = {
      type: "completed",
      taskId: "t1",
      agentId: "a1",
      result: "fini",
      resultTruncated: false,
      usage,
    };
    expect(applyTaskLifecycleEvent(running, event, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { status: "review", result: "fini", usage },
        entry: { kind: "task.completed" },
      },
    });
  });

  it("applique task.failed (avec le motif dans le journal)", () => {
    const event: TaskLifecycleEvent = {
      type: "failed",
      taskId: "t1",
      agentId: "a1",
      reason: "max_turns",
      message: "trop de tours",
      usage: null,
    };
    expect(applyTaskLifecycleEvent(running, event, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { status: "todo", failure: { kind: "failed", reason: "max_turns" } },
        entry: { kind: "task.failed", message: expect.stringContaining("max_turns") },
      },
    });
  });

  it("applique task.rejected", () => {
    const event: TaskLifecycleEvent = {
      type: "rejected",
      taskId: "t1",
      agentId: "a1",
      reason: "capacity_reached",
      message: "plein",
    };
    expect(applyTaskLifecycleEvent(task(), event, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { failure: { kind: "rejected" } },
        entry: { kind: "task.rejected" },
      },
    });
  });

  it("ignore un doublon (tâche déjà dans l'état visé) sans erreur", () => {
    const started = applyTaskLifecycleEvent(
      task(),
      { type: "started", taskId: "t1", agentId: "a1" },
      9,
      ada,
    );
    if (!started.ok || started.value.outcome !== "applied") throw new Error("attendu : appliqué");
    expect(
      applyTaskLifecycleEvent(
        started.value.task,
        { type: "started", taskId: "t1", agentId: "a1" },
        10,
        ada,
      ),
    ).toEqual({ ok: true, value: { outcome: "ignored" } });
  });

  it("ignore un événement d'un autre agent ou d'une tâche remise à faire", () => {
    const completed: TaskLifecycleEvent = {
      type: "completed",
      taskId: "t1",
      agentId: "a2",
      result: "x",
      resultTruncated: false,
      usage,
    };
    expect(applyTaskLifecycleEvent(running, completed, 1, ada)).toEqual({
      ok: true,
      value: { outcome: "ignored" },
    });
    expect(applyTaskLifecycleEvent(task(), { ...completed, agentId: "a1" }, 1, ada)).toEqual({
      ok: true,
      value: { outcome: "ignored" },
    });
  });

  it("applique un second rejet de même contenu (limite connue : le doublon multi-onglets passe)", () => {
    const event: TaskLifecycleEvent = {
      type: "rejected",
      taskId: "t1",
      agentId: "a1",
      reason: "agent_busy",
      message: "occupé",
    };
    const first = applyTaskLifecycleEvent(task(), event, 1, ada);
    if (!first.ok || first.value.outcome !== "applied") throw new Error("attendu : appliqué");
    expect(applyTaskLifecycleEvent(first.value.task, event, 2, ada)).toMatchObject({
      ok: true,
      value: { outcome: "applied", entry: { kind: "task.rejected" } },
    });
  });

  it("refuse une consommation invalide (événement malformé)", () => {
    const event: TaskLifecycleEvent = {
      type: "completed",
      taskId: "t1",
      agentId: "a1",
      result: "x",
      resultTruncated: false,
      usage: { ...usage, costUsd: -1 },
    };
    expect(applyTaskLifecycleEvent(running, event, 1, ada)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "usage" },
    });
  });

  it("ignore task.started quand l'agent n'est plus dans le bureau de la tâche", () => {
    const event: TaskLifecycleEvent = { type: "started", taskId: "t1", agentId: "a1" };
    expect(applyTaskLifecycleEvent(task(), event, 9, { id: "a1", officeId: "o2" })).toEqual({
      ok: true,
      value: { outcome: "ignored" },
    });
    expect(applyTaskLifecycleEvent(task(), event, 9, null)).toEqual({
      ok: true,
      value: { outcome: "ignored" },
    });
  });
});
