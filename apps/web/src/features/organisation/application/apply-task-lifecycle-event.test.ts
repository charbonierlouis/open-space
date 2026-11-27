import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import { DISPATCH_LEASE_MS } from "../domain/task";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";

const usage = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};
const ATT = "att-1";
const started: TaskLifecycleEvent = {
  type: "started",
  taskId: "task-1",
  agentId: "agent-1",
  attemptId: ATT,
};
const completed: TaskLifecycleEvent = {
  type: "completed",
  taskId: "task-1",
  agentId: "agent-1",
  attemptId: ATT,
  result: "fini",
  resultTruncated: false,
  usage,
};

const setup = async (status: "backlog" | "todo" | "in_progress" = "todo") => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture()],
    agents: [agentFixture()],
    tasks: [
      taskFixture({
        status,
        // « todo » = réservée : un `started` n'est accepté que pour une tâche réservée.
        attempt: { id: ATT, claimedAt: 1 },
      }),
    ],
  });
  return world;
};

describe("ApplyTaskLifecycleEvent", () => {
  it("started verrouille le bureau, puis l'agent, puis la tâche (ordre documenté)", async () => {
    const world = await setup();
    const locks: string[] = [];
    const useCase = new ApplyTaskLifecycleEvent(
      recordLocks(world.uow, locks),
      world.ids,
      world.clock,
    );
    await useCase.execute(started);
    expect(locks).toEqual(["office:office-1", "agent:agent-1", "task:task-1"]);
  });

  it("un autre événement ne verrouille que la tâche", async () => {
    const world = await setup("in_progress");
    const locks: string[] = [];
    await new ApplyTaskLifecycleEvent(
      recordLocks(world.uow, locks),
      world.ids,
      world.clock,
    ).execute(completed);
    expect(locks).toEqual(["task:task-1"]);
  });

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

  it("ignore (sans erreur) un événement pour une tâche inconnue ou supprimée", async () => {
    const world = await setup();
    for (const event of [started, completed]) {
      expect(
        await new ApplyTaskLifecycleEvent(...world.deps).execute({ ...event, taskId: "absent" }),
      ).toEqual({ ok: true, value: { outcome: "ignored" } });
    }
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("scénario : started X perdu, réservation expirée, refus task_already_running Y, puis fin de X écrite", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [taskFixture()],
    });
    const apply = new ApplyTaskLifecycleEvent(...world.deps);
    const claim = new ClaimTasksForDispatch(...world.deps);
    const first = await claim.execute(5);
    const x = first.ok ? first.value[0]?.attemptId : undefined;
    // Le `task.started` de X n'est jamais relayé ; la réservation expire, T est réservée sous Y.
    world.clock.advance(DISPATCH_LEASE_MS);
    const second = await claim.execute(5);
    const y = second.ok ? second.value[0]?.attemptId : undefined;
    expect(x).toBeDefined();
    expect(y).toBeDefined();
    expect(y).not.toBe(x);
    await apply.execute({
      type: "rejected",
      taskId: "task-1",
      agentId: "agent-1",
      attemptId: y!,
      reason: "task_already_running",
      message: "déjà",
    });
    // La tâche n'est plus répartissable à l'aveugle : aucune troisième réservation.
    world.clock.advance(DISPATCH_LEASE_MS * 2);
    expect(await claim.execute(5)).toEqual({ ok: true, value: [] });
    // La fin de X est acceptée : le résultat n'est pas perdu.
    const finished = await apply.execute({ ...completed, attemptId: x! });
    expect(finished).toEqual({ ok: true, value: { outcome: "applied" } });
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "review", result: "fini" });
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

  it("ignore task.started d'un agent qui n'est plus dans le bureau de la tâche", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
      agents: [agentFixture({ officeId: "office-2" })],
      tasks: [taskFixture({ status: "todo" })],
    });
    const result = await new ApplyTaskLifecycleEvent(...world.deps).execute(started);
    expect(result).toEqual({ ok: true, value: { outcome: "ignored" } });
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "todo" });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("ignore task.started d'un agent inconnu", async () => {
    const world = await setup();
    const result = await new ApplyTaskLifecycleEvent(...world.deps).execute({
      ...started,
      agentId: "inconnu",
    });
    expect(result).toEqual({ ok: true, value: { outcome: "ignored" } });
  });

  it("ignore la fin d'une exécution ancienne : la tâche a déjà été reprise sous une autre tentative", async () => {
    const world = await setup("in_progress");
    const result = await new ApplyTaskLifecycleEvent(...world.deps).execute({
      ...completed,
      attemptId: "ancienne",
    });
    expect(result).toEqual({ ok: true, value: { outcome: "ignored" } });
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "in_progress" });
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  // Un `started` relayé en retard (tâche de nouveau à faire, sans réservation) est ignoré : il ne
  // peut ni rouvrir une tâche terminée ni écraser une réservation.
  it("une session courte (started puis failed) relayée en retard par un second onglet est ignorée", async () => {
    const world = await setup("todo");
    const apply = new ApplyTaskLifecycleEvent(...world.deps);
    const failed: TaskLifecycleEvent = {
      type: "failed",
      taskId: "task-1",
      agentId: "agent-1",
      attemptId: ATT,
      reason: "max_turns",
      message: "trop long",
      usage: null,
    };
    // Premier onglet : la session complète est relayée.
    await apply.execute(started);
    await apply.execute(failed);
    // Second onglet : mêmes événements, relayés en retard, quand la tâche est de nouveau à faire.
    expect(await apply.execute(started)).toEqual({ ok: true, value: { outcome: "ignored" } });
    expect(await apply.execute(failed)).toEqual({ ok: true, value: { outcome: "ignored" } });
    const kinds = world.uow.snapshot().activity.map((e) => e.kind);
    expect(kinds.filter((k) => k === "task.started")).toHaveLength(1);
    expect(kinds.filter((k) => k === "task.failed")).toHaveLength(1);
    expect(world.uow.snapshot().tasks[0]).toMatchObject({
      status: "todo",
      failure: { kind: "failed" },
    });
  });

  it("un événement started sur une tâche du backlog est ignoré : rien n'est écrit", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture()],
      agents: [agentFixture()],
      tasks: [taskFixture({ status: "backlog", agentId: null })],
    });
    const before = world.uow.snapshot();
    const result = await new ApplyTaskLifecycleEvent(...world.deps).execute(started);
    expect(result).toEqual({ ok: true, value: { outcome: "ignored" } });
    expect(world.uow.snapshot()).toEqual(before);
    expect(world.uow.snapshot().tasks[0]?.status).toBe("backlog");
  });
});
