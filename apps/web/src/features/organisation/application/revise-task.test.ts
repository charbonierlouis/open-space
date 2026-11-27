import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ReviseTask } from "./revise-task";

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [agentFixture(), agentFixture({ id: "foreign", officeId: "office-2" })],
    tasks: [taskFixture({ status: "backlog", agentId: null, title: "Avant" })],
  });
  return world;
};

describe("ReviseTask (titre, description + affectation dans une seule transaction)", () => {
  it("applique la modification et l'affectation ensemble", async () => {
    const world = await setup();
    const result = await new ReviseTask(...world.deps).execute("task-1", {
      changes: { title: "Après" },
      agentId: "agent-1",
    });
    expect(result).toMatchObject({
      ok: true,
      value: { title: "Après", agentId: "agent-1", status: "todo" },
    });
    expect(world.uow.snapshot().activity.map((e) => e.kind)).toEqual(["task.assigned"]);
  });

  it("un échec de l'affectation (agent d'un autre bureau) ne laisse aucune modification du titre", async () => {
    const world = await setup();
    const before = world.uow.snapshot();
    const result = await new ReviseTask(...world.deps).execute("task-1", {
      changes: { title: "Après", description: "D" },
      agentId: "foreign",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "agent_not_in_office" } });
    expect(world.uow.snapshot()).toEqual(before);
  });

  it("un agent inconnu est refusé sans toucher au titre", async () => {
    const world = await setup();
    const before = world.uow.snapshot();
    expect(
      await new ReviseTask(...world.deps).execute("task-1", {
        changes: { title: "Après" },
        agentId: "absent",
      }),
    ).toMatchObject({ error: { code: "unknown_reference", field: "agentId" } });
    expect(world.uow.snapshot()).toEqual(before);
  });

  it("une modification invalide n'entraîne aucune affectation", async () => {
    const world = await setup();
    const before = world.uow.snapshot();
    expect(
      await new ReviseTask(...world.deps).execute("task-1", {
        changes: { title: "" },
        agentId: "agent-1",
      }),
    ).toMatchObject({ error: { code: "invalid", field: "title" } });
    expect(world.uow.snapshot()).toEqual(before);
  });

  it("peut désaffecter (agentId: null) avec une modification", async () => {
    const world = await setup();
    await world.put({ tasks: [taskFixture({ agentId: "agent-1" })] });
    expect(
      await new ReviseTask(...world.deps).execute("task-1", {
        changes: { description: "D" },
        agentId: null,
      }),
    ).toMatchObject({ ok: true, value: { description: "D", agentId: null } });
  });

  it("sans modification ni agent, renvoie la tâche (not_found si inconnue)", async () => {
    const world = await setup();
    const revise = new ReviseTask(...world.deps);
    expect(await revise.execute("task-1", { changes: {} })).toMatchObject({
      ok: true,
      value: { id: "task-1" },
    });
    expect(await revise.execute("absent", { changes: {} })).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("verrouille le bureau, l'agent puis la tâche (ordre documenté)", async () => {
    const world = await setup();
    const locks: string[] = [];
    await new ReviseTask(recordLocks(world.uow, locks), world.ids, world.clock).execute("task-1", {
      changes: { title: "Après" },
      agentId: "agent-1",
    });
    expect(locks.slice(0, 3)).toEqual(["office:office-1", "agent:agent-1", "task:task-1"]);
  });
});
