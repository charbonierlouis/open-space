import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { CreateTask } from "./create-task";

const base = { officeId: "office-1", title: "Écrire", description: "Un texte" };

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [agentFixture(), agentFixture({ id: "other", officeId: "office-2" })],
  });
  return world;
};

describe("CreateTask", () => {
  it("crée une tâche sans agent dans le backlog et journalise seulement task.created", async () => {
    const world = await setup();
    const result = await new CreateTask(...world.deps).execute(base);
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", status: "backlog", agentId: null, title: "Écrire", feedback: null },
    });
    expect(world.uow.snapshot().activity.map((e) => e.kind)).toEqual(["task.created"]);
  });

  it("affecte l'agent donné et journalise aussi task.assigned", async () => {
    const world = await setup();
    const result = await new CreateTask(...world.deps).execute({ ...base, agentId: "agent-1" });
    expect(result).toMatchObject({ ok: true, value: { agentId: "agent-1", status: "todo" } });
    expect(world.uow.snapshot().activity.map((e) => e.kind)).toEqual([
      "task.created",
      "task.assigned",
    ]);
  });

  it("ordonne de façon déterministe task.created puis task.assigned (instants distincts)", async () => {
    const world = await setup();
    await new CreateTask(...world.deps).execute({ ...base, agentId: "agent-1" });
    const [created, assigned] = world.uow.snapshot().activity;
    expect(created).toMatchObject({ kind: "task.created", at: 1000 });
    expect(assigned).toMatchObject({ kind: "task.assigned", at: 1001 });
  });

  it("traite agentId null comme l'absence d'agent", async () => {
    const world = await setup();
    const result = await new CreateTask(...world.deps).execute({ ...base, agentId: null });
    expect(result).toMatchObject({ ok: true, value: { agentId: null, status: "backlog" } });
  });

  it("refuse un bureau inconnu, un agent inconnu, un agent d'un autre bureau", async () => {
    const world = await setup();
    const create = new CreateTask(...world.deps);
    expect(await create.execute({ ...base, officeId: "absent" })).toMatchObject({
      error: { code: "unknown_reference", field: "officeId" },
    });
    expect(await create.execute({ ...base, agentId: "absent" })).toMatchObject({
      error: { code: "unknown_reference", field: "agentId" },
    });
    expect(await create.execute({ ...base, agentId: "other" })).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
    expect(world.uow.snapshot().tasks).toEqual([]);
  });

  it("refuse un titre invalide", async () => {
    const world = await setup();
    expect(await new CreateTask(...world.deps).execute({ ...base, title: " " })).toMatchObject({
      error: { code: "invalid", field: "title" },
    });
  });
});

describe("CreateTask : tâche confiée au CEO (#87)", () => {
  it("accepte une tâche attribuée au CEO dans son bureau : à faire, en attente de répartition", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", seats: 6 })],
      agents: [
        agentFixture({ id: "agent-ceo", kind: "ceo", officeId: "office-ceo", allowedTools: [] }),
      ],
    });
    const result = await new CreateTask(...world.deps).execute({
      officeId: "office-ceo",
      agentId: "agent-ceo",
      title: "À répartir",
      description: "",
    });
    expect(result).toMatchObject({
      ok: true,
      value: { status: "todo", officeId: "office-ceo", agentId: "agent-ceo" },
    });
  });
});
