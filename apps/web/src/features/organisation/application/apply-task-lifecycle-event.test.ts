import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";

const usage = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};
const started: TaskLifecycleEvent = { type: "started", taskId: "task-1", agentId: "agent-1" };
const completed: TaskLifecycleEvent = {
  type: "completed",
  taskId: "task-1",
  agentId: "agent-1",
  result: "fini",
  resultTruncated: false,
  usage,
};

const setup = async (status: "todo" | "in_progress" = "todo") => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture()],
    agents: [agentFixture()],
    tasks: [taskFixture({ status })],
  });
  return world;
};

describe("ApplyTaskLifecycleEvent", () => {
  it("applique l'événement, enregistre la tâche et journalise dans la même unité de travail", async () => {
    const world = await setup();
    expect(await new ApplyTaskLifecycleEvent(...world.deps).execute(started)).toEqual({
      ok: true,
      value: { outcome: "applied" },
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.tasks[0]).toMatchObject({ status: "in_progress" });
    expect(snapshot.activity).toMatchObject([{ kind: "task.started", taskId: "task-1" }]);
  });

  it("ignore un doublon : aucune écriture, aucune entrée de journal", async () => {
    const world = await setup("in_progress");
    const result = await new ApplyTaskLifecycleEvent(...world.deps).execute(started);
    expect(result).toEqual({ ok: true, value: { outcome: "ignored" } });
    expect(world.uow.snapshot().activity).toEqual([]);
    expect(world.uow.snapshot().tasks[0]?.updatedAt).toBe(1);
  });

  it("deux relais concurrents du même événement : un appliqué, un ignoré, un seul journal", async () => {
    const world = await setup("in_progress");
    const apply = new ApplyTaskLifecycleEvent(...world.deps);
    const results = await Promise.all([apply.execute(completed), apply.execute(completed)]);
    expect(results.map((r) => (r.ok ? r.value.outcome : "erreur")).sort()).toEqual([
      "applied",
      "ignored",
    ]);
    const snapshot = world.uow.snapshot();
    expect(snapshot.tasks[0]).toMatchObject({ status: "review", result: "fini" });
    expect(snapshot.activity.filter((e) => e.kind === "task.completed")).toHaveLength(1);
  });

  it("renvoie not_found pour une tâche inconnue", async () => {
    const world = await setup();
    expect(
      await new ApplyTaskLifecycleEvent(...world.deps).execute({ ...started, taskId: "absent" }),
    ).toMatchObject({ error: { code: "not_found" } });
  });

  it("refuse une consommation invalide sans rien écrire", async () => {
    const world = await setup("in_progress");
    const result = await new ApplyTaskLifecycleEvent(...world.deps).execute({
      ...completed,
      usage: { ...usage, costUsd: -1 },
    });
    expect(result).toMatchObject({ error: { code: "invalid", field: "usage" } });
    expect(world.uow.snapshot().activity).toEqual([]);
  });
});
