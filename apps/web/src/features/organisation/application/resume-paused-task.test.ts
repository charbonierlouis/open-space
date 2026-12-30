import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { Agent } from "../domain/agent";
import type { Task } from "../domain/task";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { ListCeoTeam } from "./list-ceo-team";
import { ReconcileRunningTasks } from "./reconcile-running-tasks";
import { ResumePausedTask } from "./resume-paused-task";
import { StartWorkflowRun } from "./start-workflow-run";

const HOURS = 3_600_000;

const setup = async (tasks: Task[] = [taskFixture()], agent: Partial<Agent> = {}) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture({ workingDirectory: "projet" })],
    agents: [agentFixture(agent), agentFixture({ id: "agent-2", name: "Bob" })],
    tasks,
  });
  const claim = async (capacity = 5) => {
    const claimed = await new ClaimTasksForDispatch(...world.deps).execute(capacity);
    if (!claimed.ok) throw new Error(claimed.error.message);
    return claimed.value;
  };
  const apply = new ApplyTaskLifecycleEvent(...world.deps);
  /** Démarre la première tâche réservée, puis la met en pause. */
  const pause = async (capacity = 5) => {
    const [assignment] = await claim(capacity);
    if (!assignment) throw new Error("aucune tâche répartie");
    const ref = {
      taskId: assignment.taskId,
      agentId: assignment.agent.id,
      attemptId: assignment.attemptId,
    };
    await apply.execute({ type: "started", ...ref });
    expect(await apply.execute({ type: "paused", ...ref })).toEqual({
      ok: true,
      value: { outcome: "applied" },
    });
    return ref;
  };
  const resume = (capacity = 5, taskId = "task-1") =>
    new ResumePausedTask(...world.deps).execute(taskId, capacity);
  const reconcile = (alive: { taskId: string; attemptId: string; paused?: boolean }[]) =>
    new ReconcileRunningTasks(...world.deps).execute({ alive });
  const task = (id = "task-1") => world.uow.snapshot().tasks.find((t) => t.id === id)!;
  return { world, claim, apply, pause, resume, reconcile, task };
};

describe("tâche en pause (#423)", () => {
  it("reste en cours, garde sa tentative et le note au journal ; un second relais est ignoré", async () => {
    const { world, apply, pause, task } = await setup();
    const ref = await pause();
    expect(task()).toMatchObject({
      status: "in_progress",
      attempt: { id: ref.attemptId },
      pausedAt: world.clock.now(),
    });
    expect(await apply.execute({ type: "paused", ...ref })).toEqual({
      ok: true,
      value: { outcome: "ignored" },
    });
    const kinds = world.uow.snapshot().activity.map((entry) => entry.kind);
    expect(kinds.filter((kind) => kind === "task.paused")).toHaveLength(1);
  });

  it("ignore la pause d'une autre tentative ou d'un autre agent", async () => {
    const { claim, apply, task } = await setup();
    const [assignment] = await claim();
    const ref = { taskId: "task-1", agentId: "agent-1", attemptId: assignment!.attemptId };
    await apply.execute({ type: "started", ...ref });
    for (const over of [{ attemptId: "autre" }, { agentId: "agent-2" }]) {
      expect(await apply.execute({ type: "paused", ...ref, ...over })).toMatchObject({
        value: { outcome: "ignored" },
      });
    }
    expect(task().pausedAt).toBeNull();
  });

  it("libère sa place, mais pas son agent", async () => {
    const { claim, pause } = await setup([
      taskFixture(),
      taskFixture({ id: "task-2", createdAt: 2 }),
      taskFixture({ id: "task-3", agentId: "agent-2", createdAt: 3 }),
    ]);
    await pause(1);
    expect((await claim(1)).map((a) => a.taskId)).toEqual(["task-3"]);
  });

  it("son agent est occupé pour le CEO", async () => {
    const { world, pause } = await setup();
    await pause();
    const team = await new ListCeoTeam(world.uow, world.clock).execute();
    expect(team).toMatchObject({ value: [{ agentId: "agent-1", busy: true }, {}] });
  });

  it("n'est pas perdue tant que l'ordinateur la connaît, et l'est s'il l'a oubliée", async () => {
    const { world, pause, reconcile, task } = await setup();
    const { taskId, attemptId } = await pause();
    world.clock.advance(6 * HOURS);
    expect(await reconcile([{ taskId, attemptId, paused: true }])).toMatchObject({
      value: { lost: [] },
    });
    expect(task().pausedAt).not.toBeNull();
    expect(await reconcile([])).toMatchObject({ value: { lost: ["task-1"] } });
    expect(task()).toMatchObject({ status: "todo", pausedAt: null, failure: { kind: "lost" } });
  });

  it("à la reconnexion, l'état suit ce que dit l'ordinateur", async () => {
    const { pause, reconcile, task } = await setup();
    const { taskId, attemptId } = await pause();
    await reconcile([{ taskId, attemptId }]);
    expect(task().pausedAt).toBeNull();
    await reconcile([{ taskId, attemptId, paused: true }]);
    expect(task().pausedAt).not.toBeNull();
    // Une autre tentative ne dit rien de celle-ci.
    await reconcile([{ taskId, attemptId: "autre" }]);
    expect(task().pausedAt).not.toBeNull();
  });

  it.each([
    ["terminée", { type: "completed", result: "ok", resultTruncated: false }, "review"],
    ["abandonnée", { type: "failed", reason: "interrupted", message: "x" }, "todo"],
  ] as const)("%s : la pause est levée", async (_, end, status) => {
    const { apply, pause, task } = await setup();
    const ref = await pause();
    const usage = {
      inputTokens: 1,
      outputTokens: 1,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      costUsd: 0,
      durationMs: 1,
      numTurns: 1,
    };
    await apply.execute({ ...end, ...ref, usage });
    expect(task()).toMatchObject({ status, pausedAt: null, attempt: null });
  });

  it("étape de workflow : la pause est notée, l'étape n'est ni échouée ni relancée", async () => {
    const { world, claim, pause, task } = await setup();
    await world.put({ workflows: [workflowFixture()] });
    const started = await new StartWorkflowRun(...world.deps).execute("task-1", {
      workflowId: workflowFixture().id,
    });
    expect(started.ok).toBe(true);
    await pause();
    expect(task().pausedAt).not.toBeNull();
    expect(world.uow.snapshot().workflowRuns[0]).toMatchObject({ status: "running" });
    expect(await claim()).toEqual([]);
  });
});

describe("ResumePausedTask (#423)", () => {
  it("rend la configuration ACTUELLE de l'agent, sous la même tentative, et reprend sa place", async () => {
    const { world, claim, pause, resume, task } = await setup([
      taskFixture(),
      taskFixture({ id: "task-3", agentId: "agent-2", createdAt: 3 }),
    ]);
    const { attemptId } = await pause(1);
    await world.put({ agents: [agentFixture({ allowedTools: ["Read"], systemPrompt: "Neuf." })] });
    const resumed = await resume(1);
    expect(resumed).toMatchObject({
      ok: true,
      value: {
        taskId: "task-1",
        attemptId,
        workingDirectory: "projet",
        agent: { id: "agent-1", allowedTools: ["Read"] },
      },
    });
    expect(resumed.ok && resumed.value.agent.systemPrompt).toContain("Neuf.");
    expect(task().pausedAt).toBeNull();
    expect(await claim(1)).toEqual([]);
    expect(world.uow.snapshot().activity.at(-1)?.kind).toBe("task.resumed");
  });

  it("suit la règle de place de la répartition : refusée sans place, la tâche reste en pause", async () => {
    const { claim, pause, resume, task } = await setup([
      taskFixture(),
      taskFixture({ id: "task-3", agentId: "agent-2", createdAt: 3 }),
    ]);
    await pause(1);
    // Une simple réservation, pas encore démarrée, prend déjà la place.
    expect(await claim(1)).toHaveLength(1);
    expect(await resume(1)).toMatchObject({ ok: false, error: { code: "no_free_seat" } });
    expect(task().pausedAt).not.toBeNull();
    expect((await resume(2)).ok).toBe(true);
  });

  it("la limite de l'entreprise prime sur la capacité annoncée", async () => {
    const { world, claim, pause, resume } = await setup([
      taskFixture(),
      taskFixture({ id: "task-3", agentId: "agent-2", createdAt: 3 }),
    ]);
    await pause();
    await claim();
    world.uow.setAgentLimit(1);
    expect(await resume(10)).toMatchObject({ error: { code: "no_free_seat" } });
  });

  it("refuse une tâche inconnue ou qui n'est pas en pause ; deux reprises n'en font qu'une", async () => {
    const { pause, resume } = await setup();
    expect(await resume(5, "inconnue")).toMatchObject({ error: { code: "not_found" } });
    expect(await resume()).toMatchObject({ error: { code: "task_not_paused" } });
    await pause();
    expect((await resume()).ok).toBe(true);
    expect(await resume()).toMatchObject({ error: { code: "task_not_paused" } });
  });
});
