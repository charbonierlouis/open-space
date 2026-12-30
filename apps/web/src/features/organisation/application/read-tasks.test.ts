import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../testing/fake-clock";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { GetTask } from "./get-task";
import { DEFAULT_TASK_PAGE_SIZE, ListTasks, MAX_TASK_PAGE_SIZE } from "./list-tasks";

describe("ListTasks / GetTask", () => {
  it("filtre par bureau, agent et statut", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
      agents: [agentFixture()],
      tasks: [
        taskFixture({ id: "t1", status: "todo" }),
        taskFixture({ id: "t2", status: "review" }),
        taskFixture({ id: "t3", officeId: "office-2", agentId: null }),
      ],
    });
    const list = new ListTasks(world.uow, new FakeClock());
    const ids = async (filter?: Parameters<ListTasks["execute"]>[0]) => {
      const result = await list.execute(filter);
      return result.ok ? result.value.tasks.map((t) => t.id) : [];
    };
    expect(await ids()).toEqual(["t1", "t2", "t3"]);
    expect(await ids({ officeId: "office-2" })).toEqual(["t3"]);
    expect(await ids({ agentId: "agent-1" })).toEqual(["t1", "t2"]);
    expect(await ids({ status: "review" })).toEqual(["t2"]);
  });

  describe("archivage (#449)", () => {
    const HOUR = 60 * 60 * 1000;
    const seed = async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        tasks: [
          taskFixture({ id: "ancienne", status: "done", completedAt: 0 }),
          taskFixture({ id: "recente", status: "done", completedAt: 2 * HOUR, createdAt: 2 }),
          taskFixture({ id: "relue", status: "review", updatedAt: 0, createdAt: 3 }),
        ],
      });
      return world;
    };

    it("la vue courante ne contient plus les tâches terminées depuis plus de 24 h", async () => {
      const world = await seed();
      const clock = new FakeClock(24 * HOUR);
      const list = new ListTasks(world.uow, clock);
      const ids = async () => {
        const result = await list.execute();
        return result.ok ? result.value.tasks.map((t) => t.id) : [];
      };
      expect(await ids()).toEqual(["ancienne", "recente", "relue"]);
      clock.advance(60_000);
      expect(await ids()).toEqual(["recente", "relue"]);
    });

    it("la tâche archivée reste lisible telle quelle par son identifiant", async () => {
      const world = await seed();
      const found = await new GetTask(world.uow).execute("ancienne");
      expect(found).toMatchObject({ ok: true, value: { status: "done", completedAt: 0 } });
    });
  });

  describe("pagination (limit plafonné, offset)", () => {
    const seed = async (n: number) => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        tasks: Array.from({ length: n }, (_, i) =>
          taskFixture({ id: `t${i + 1}`, agentId: null, createdAt: i + 1 }),
        ),
      });
      return new ListTasks(world.uow, new FakeClock());
    };

    it("pagine avec limit et offset et annonce la page suivante (nextOffset)", async () => {
      const list = await seed(5);
      const first = await list.execute({ limit: 2 });
      expect(first).toMatchObject({ ok: true, value: { nextOffset: 2 } });
      expect(first.ok && first.value.tasks.map((t) => t.id)).toEqual(["t1", "t2"]);
      const last = await list.execute({ limit: 2, offset: 4 });
      expect(last).toMatchObject({ ok: true, value: { nextOffset: null } });
      expect(last.ok && last.value.tasks.map((t) => t.id)).toEqual(["t5"]);
      const exact = await list.execute({ limit: 5 });
      expect(exact).toMatchObject({ ok: true, value: { nextOffset: null } });
    });

    it("applique une limite par défaut de 100 et plafonne à 200", async () => {
      expect([DEFAULT_TASK_PAGE_SIZE, MAX_TASK_PAGE_SIZE]).toEqual([100, 200]);
      const list = await seed(101);
      const page = await list.execute();
      expect(page.ok && page.value.tasks).toHaveLength(100);
      expect(page).toMatchObject({ ok: true, value: { nextOffset: 100 } });
    });

    it("refuse une limite hors de 1 à 200 ou un offset négatif ou non entier", async () => {
      const list = await seed(1);
      for (const limit of [0, 201, 1.5, -1]) {
        expect(await list.execute({ limit })).toMatchObject({
          error: { code: "invalid", field: "limit" },
        });
      }
      for (const offset of [-1, 0.5]) {
        expect(await list.execute({ offset })).toMatchObject({
          error: { code: "invalid", field: "offset" },
        });
      }
    });
  });

  it("renvoie une tâche, ou not_found", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()], tasks: [taskFixture({ agentId: null })] });
    const get = new GetTask(world.uow);
    expect(await get.execute("task-1")).toMatchObject({ ok: true, value: { id: "task-1" } });
    expect(await get.execute("absent")).toMatchObject({ error: { code: "not_found" } });
  });
});
