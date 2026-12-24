import { beforeEach, describe, expect, it } from "vitest";
import { DISPATCH_LEASE_MS } from "@open-space/shared/domain";
import {
  agentFixture,
  agentGroupFixture,
  completedFixture,
  failedFixture,
  officeFixture,
  startedFixture,
} from "../../../testing/organisation-fixtures";
import {
  createOrganisationWorld,
  type OrganisationWorld,
} from "../../../testing/organisation-world";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { AssignTask } from "./assign-task";
import { ChangeTaskStatus } from "./change-task-status";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { CreateTask } from "./create-task";
import { DeleteAgentGroup } from "./delete-agent-group";
import { ReviseTask } from "./revise-task";
import { UpdateAgentGroup } from "./update-agent-group";
import { UpdateOffice } from "./update-office";

// Tâches confiées à un groupe (#415), de la création à la revue.

let world: OrganisationWorld;

beforeEach(async () => {
  world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [agentFixture({ id: "lea" }), agentFixture({ id: "tom" }), agentFixture({ id: "zoe" })],
    groups: [
      agentGroupFixture({ id: "devs", memberIds: ["lea", "tom"] }),
      agentGroupFixture({ id: "vide", name: "Vide", memberIds: [] }),
      agentGroupFixture({ id: "loin", name: "Loin", officeId: "office-2", memberIds: [] }),
    ],
  });
});

const create = async (groupId: string | null = "devs", title = "Écrire") => {
  const result = await new CreateTask(...world.deps).execute({
    officeId: "office-1",
    title,
    description: "",
    groupId,
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const claim = async (capacity = 9) => {
  const result = await new ClaimTasksForDispatch(...world.deps).execute(capacity);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.map((a) => ({
    taskId: a.taskId,
    agentId: a.agent.id,
    attemptId: a.attemptId,
  }));
};
const apply = (event: Parameters<ApplyTaskLifecycleEvent["execute"]>[0]) =>
  new ApplyTaskLifecycleEvent(...world.deps).execute(event);
const change = (...args: Parameters<ChangeTaskStatus["execute"]>) =>
  new ChangeTaskStatus(...world.deps).execute(...args);
const task = (id: string) => world.uow.snapshot().tasks.find((t) => t.id === id);
const only = <T>(items: T[]): T => {
  expect(items).toHaveLength(1);
  return items[0] as T;
};

describe("confier à un groupe", () => {
  it("la tâche créée est à faire, sans agent, et le journal nomme le groupe", async () => {
    const created = await create();
    expect(task(created.id)).toMatchObject({ status: "todo", agentId: null, groupId: "devs" });
    expect(world.uow.snapshot().activity.at(-1)).toMatchObject({
      kind: "task.assigned",
      agentId: null,
      message: expect.stringContaining("Développeurs"),
    });
  });

  it("groupe inconnu, d'un autre bureau ou vide : refusé, rien n'est écrit", async () => {
    for (const groupId of ["nope", "loin", "vide"]) {
      expect(
        await new CreateTask(...world.deps).execute({
          officeId: "office-1",
          title: "T",
          description: "",
          groupId,
        }),
      ).toMatchObject({ error: { field: "groupId" } });
    }
    expect(world.uow.snapshot().tasks).toEqual([]);
  });

  it("une tâche du backlog passe au groupe, puis à un agent précis, puis revient au backlog", async () => {
    const { id } = await create(null);
    const revise = new ReviseTask(...world.deps);
    expect(await revise.execute(id, { changes: { title: "Neuf" }, groupId: "devs" })).toMatchObject(
      { value: { title: "Neuf", status: "todo", groupId: "devs", agentId: null } },
    );
    expect(await revise.execute(id, { changes: {}, agentId: "zoe" })).toMatchObject({
      value: { groupId: null, agentId: "zoe" },
    });
    expect(await new AssignTask(...world.deps).execute(id, null)).toMatchObject({
      value: { status: "backlog", groupId: null },
    });
    expect(await revise.execute(id, { changes: {}, groupId: "nope" })).toMatchObject({
      error: { code: "unknown_reference", field: "groupId" },
    });
    expect(await revise.execute("nope", { changes: {}, groupId: "devs" })).toMatchObject({
      error: { code: "not_found" },
    });
  });
});

describe("répartir", () => {
  it("deux tâches partent chez deux membres ; un second passage ne réserve rien de plus", async () => {
    const [a, b, c] = [await create(), await create(), await create()];
    expect(await claim()).toMatchObject([
      { taskId: a.id, agentId: "lea" },
      { taskId: b.id, agentId: "tom" },
    ]);
    expect(await claim()).toEqual([]);
    expect(task(c.id)).toMatchObject({ agentId: null, attempt: null });
  });

  it("deux répartitions simultanées : une seule tentative, un seul agent", async () => {
    const { id } = await create();
    const [first, second] = await Promise.all([claim(), claim()]);
    const kept = only([...first, ...second]);
    expect(kept).toMatchObject({ taskId: id, agentId: "lea" });
    expect(task(id)).toMatchObject({ agentId: "lea", attempt: { id: kept.attemptId } });
  });

  it("réservation expirée sans démarrage : un autre membre peut la prendre", async () => {
    const { id } = await create();
    await claim();
    world.clock.advance(DISPATCH_LEASE_MS + 1);
    await new UpdateAgentGroup(world.uow, world.clock).execute("devs", { memberIds: ["tom"] });
    expect(await claim()).toMatchObject([{ taskId: id, agentId: "tom" }]);
  });

  it("A réservé, réservation expirée, B refusé car la tâche tourne : le résultat d'A est enregistré", async () => {
    const { id } = await create();
    const a = only(await claim());
    world.clock.advance(DISPATCH_LEASE_MS + 1);
    await new UpdateAgentGroup(world.uow, world.clock).execute("devs", { memberIds: ["tom"] });
    const b = only(await claim());
    expect([a.agentId, b.agentId]).toEqual(["lea", "tom"]);
    await apply({ type: "rejected", ...b, reason: "task_already_running", message: "x" });
    expect(task(id)).toMatchObject({ agentId: "tom", failure: { kind: "running_elsewhere" } });
    expect(await claim()).toEqual([]);
    expect(await apply({ ...completedFixture(id, "lea"), attemptId: a.attemptId })).toEqual({
      ok: true,
      value: { outcome: "applied" },
    });
    expect(task(id)).toMatchObject({
      status: "review",
      agentId: "lea",
      groupId: "devs",
      result: "ok",
    });
  });
});

describe("échec, relance et revue", () => {
  const start = async () => {
    const { id } = await create();
    const { agentId, attemptId } = only(await claim());
    await apply({ ...startedFixture(id, agentId), attemptId });
    return { id, agentId, attemptId };
  };

  it("« Relancer » après un échec : retour au groupe, le journal garde l'agent", async () => {
    const { id, agentId, attemptId } = await start();
    await apply({ ...failedFixture(id, agentId), attemptId });
    expect(task(id)).toMatchObject({ agentId: "lea" });
    await change(id, "retry");
    expect(task(id)).toMatchObject({ status: "todo", agentId: null, groupId: "devs" });
    const entry = world.uow.snapshot().activity.at(-1);
    expect(entry).toMatchObject({ kind: "task.retried", agentId: "lea" });
    expect(entry?.message).not.toContain("backlog");
  });

  it("retour de revue : même agent, même si un autre membre est libre avant lui", async () => {
    const older = await create();
    const first = only(await claim());
    const { id } = await create();
    const { agentId, attemptId } = only(await claim());
    expect(agentId).toBe("tom");
    await apply({ ...completedFixture(older.id, "lea"), attemptId: first.attemptId });
    await apply({ ...completedFixture(id, agentId), attemptId });
    await change(id, "rework", "mieux");
    expect(await claim()).toMatchObject([{ taskId: id, agentId: "tom" }]);
  });

  it("retour de revue d'un agent sorti du groupe : un autre membre la prend", async () => {
    const { id, agentId, attemptId } = await start();
    await apply({ ...completedFixture(id, agentId), attemptId });
    await new UpdateAgentGroup(world.uow, world.clock).execute("devs", { memberIds: ["tom"] });
    await change(id, "rework");
    expect(await claim()).toMatchObject([{ taskId: id, agentId: "tom" }]);
  });

  it("un membre retiré du groupe finit sa tâche en cours", async () => {
    const { id, agentId, attemptId } = await start();
    await new UpdateAgentGroup(world.uow, world.clock).execute("devs", { memberIds: [] });
    await apply({ ...completedFixture(id, agentId), attemptId });
    expect(task(id)).toMatchObject({ status: "review", agentId: "lea" });
  });
});

describe("supprimer un groupe, changer le projet du bureau", () => {
  it("refusé tant qu'une tâche ouverte le désigne ; une tâche terminée perd sa mention", async () => {
    const { id } = await create("devs", "Page d'accueil");
    const remove = () => new DeleteAgentGroup(world.uow).execute("devs");
    expect(await remove()).toMatchObject({
      error: { code: "group_has_open_tasks", message: expect.stringContaining("Page d'accueil") },
    });
    const { agentId, attemptId } = only(await claim());
    await apply({ ...completedFixture(id, agentId), attemptId });
    expect(await remove()).toMatchObject({ ok: false });
    await change(id, "approve");
    expect(await remove()).toMatchObject({ ok: true });
    expect(task(id)).toMatchObject({ status: "done", groupId: null, agentId: "lea" });
  });

  it("une tâche qui attend le groupe fige le projet du bureau", async () => {
    await create();
    expect(
      await new UpdateOffice(...world.deps).execute("office-1", { workingDirectory: "autre" }),
    ).toMatchObject({ error: { code: "task_in_progress" } });
  });
});
