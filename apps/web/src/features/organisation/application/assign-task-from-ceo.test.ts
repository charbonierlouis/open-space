import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { AssignTaskFromCeo } from "./assign-task-from-ceo";
import type { OrganisationUnitOfWork } from "./ports";

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [
      officeFixture({ id: "ceo-office", kind: "ceo", workingDirectory: "", slot: { x: 1, y: 0 } }),
      officeFixture({ id: "web", name: "Studio Web" }),
    ],
    agents: [
      agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" }),
      agentFixture({ id: "camille", name: "Camille", officeId: "web" }),
    ],
    tasks: [
      taskFixture({
        id: "t1",
        title: "Corriger le bouton",
        officeId: "ceo-office",
        agentId: "ceo",
        status: "todo",
      }),
    ],
  });
  return world;
};

const decision = { kind: "assign", agentId: "camille", reason: "Elle fait le front." } as const;

describe("AssignTaskFromCeo", () => {
  it("confie la tâche : bureau de l'agent, attribuée, trace de la décision, journal task.delegated", async () => {
    const world = await setup();
    const result = await new AssignTaskFromCeo(...world.deps).execute("t1", decision);
    expect(result).toMatchObject({
      ok: true,
      value: {
        officeId: "web",
        agentId: "camille",
        status: "todo",
        ceoDecision: { agentId: "camille", reason: "Elle fait le front.", decidedAt: 1_000 },
      },
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.tasks.find((t) => t.id === "t1")).toMatchObject({ officeId: "web" });
    expect(snapshot.activity).toMatchObject([
      { kind: "task.delegated", taskId: "t1", agentId: "camille", officeId: "web" },
    ]);
    expect(snapshot.activity[0]?.message).toContain("Camille");
  });

  it("verrouille le bureau du CEO, le bureau et l'agent cibles, puis la tâche", async () => {
    const world = await setup();
    const locks: string[] = [];
    await new AssignTaskFromCeo(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "t1",
      decision,
    );
    expect(locks).toEqual(["office:ceo-office", "office:web", "agent:camille", "task:t1"]);
  });

  it("rejouée : même résultat, ni deuxième écriture ni deuxième entrée de journal", async () => {
    const world = await setup();
    const useCase = new AssignTaskFromCeo(...world.deps);
    const first = await useCase.execute("t1", decision);
    world.clock.advance(5_000);
    const again = await useCase.execute("t1", { ...decision, reason: "Autre texte." });
    expect(again).toEqual(first);
    expect(world.uow.snapshot().activity).toHaveLength(1);
  });

  it("refus : tâche inconnue, tâche pas au CEO, agent inconnu ou CEO ; rien n'est écrit", async () => {
    const world = await setup();
    const useCase = new AssignTaskFromCeo(...world.deps);
    expect(await useCase.execute("absent", decision)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await useCase.execute("t1", { ...decision, agentId: "ghost" })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference" },
    });
    expect(await useCase.execute("t1", { ...decision, agentId: "ceo" })).toMatchObject({
      ok: false,
      error: { code: "invalid" },
    });
    expect(await useCase.execute("t1", { ...decision, reason: " " })).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "reason" },
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.activity).toEqual([]);
    expect(snapshot.tasks.find((t) => t.id === "t1")).toMatchObject({ officeId: "ceo-office" });
  });

  it("refuse une tâche qui n'est pas confiée au CEO", async () => {
    const world = await setup();
    await world.put({
      tasks: [taskFixture({ id: "t2", officeId: "web", agentId: "camille", status: "todo" })],
    });
    expect(await new AssignTaskFromCeo(...world.deps).execute("t2", decision)).toMatchObject({
      ok: false,
      error: { code: "task_not_with_ceo" },
    });
  });

  it("garde la source de la décision dans la trace (« ceo » par défaut, « user » pour un choix manuel)", async () => {
    const byCeo = await setup();
    await new AssignTaskFromCeo(...byCeo.deps).execute("t1", decision);
    expect(byCeo.uow.snapshot().tasks.find((t) => t.id === "t1")?.ceoDecision).toMatchObject({
      source: "ceo",
    });
    const byUser = await setup();
    await new AssignTaskFromCeo(...byUser.deps).execute("t1", { ...decision, source: "user" });
    expect(byUser.uow.snapshot().tasks.find((t) => t.id === "t1")?.ceoDecision).toMatchObject({
      source: "user",
    });
  });

  it("refuse une consigne reformulée quand l'utilisateur a choisi : rien n'est écrit", async () => {
    const world = await setup();
    const result = await new AssignTaskFromCeo(...world.deps).execute("t1", {
      ...decision,
      reformulatedPrompt: "Fais autre chose.",
      source: "user",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(world.uow.snapshot().tasks.find((t) => t.id === "t1")).toMatchObject({
      officeId: "ceo-office",
    });
  });

  it("l'agent a changé de bureau pendant l'attente de son verrou : verrouille son bureau courant", async () => {
    const world = await setup();
    await world.put({ offices: [officeFixture({ id: "api", name: "API", slot: { x: 2, y: 0 } })] });
    // Un déplacement concurrent est validé pendant que `getForUpdate` attend le verrou de l'agent.
    const moving: OrganisationUnitOfWork = {
      run: (work) =>
        world.uow.run((tx) =>
          work({
            ...tx,
            agents: {
              ...tx.agents,
              getForUpdate: async (id) => {
                const current = await tx.agents.get(id);
                if (current) await tx.agents.save({ ...current, officeId: "api" });
                return tx.agents.getForUpdate(id);
              },
            },
          }),
        ),
    };
    const locks: string[] = [];
    const result = await new AssignTaskFromCeo(
      recordLocks(moving, locks),
      world.ids,
      world.clock,
    ).execute("t1", decision);
    expect(result).toMatchObject({ ok: true, value: { officeId: "api" } });
    expect(locks).toEqual([
      "office:ceo-office",
      "office:web",
      "agent:camille",
      "office:api",
      "task:t1",
    ]);
  });
});
