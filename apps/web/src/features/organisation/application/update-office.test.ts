import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { UpdateOffice } from "./update-office";

describe("UpdateOffice", () => {
  it("modifie les champs fournis et met à jour updatedAt", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    world.clock.advance(500);
    const result = await new UpdateOffice(...world.deps).execute("office-1", {
      name: " Neuf ",
      seats: 5,
    });
    expect(result).toMatchObject({ ok: true, value: { name: "Neuf", seats: 5, updatedAt: 1500 } });
    expect(world.uow.snapshot().offices[0]).toMatchObject({ name: "Neuf", seats: 5 });
  });

  it("renvoie not_found pour un bureau inconnu", async () => {
    const world = createOrganisationWorld();
    expect(await new UpdateOffice(...world.deps).execute("absent", { name: "x" })).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("refuse une valeur invalide", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    expect(await new UpdateOffice(...world.deps).execute("office-1", { seats: 9 })).toMatchObject({
      error: { code: "invalid", field: "seats" },
    });
  });

  it("refuse de réduire les places sous l'effectif", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ seats: 5 })],
      agents: [
        agentFixture({ id: "a1" }),
        agentFixture({ id: "a2" }),
        agentFixture({ id: "a3" }),
        agentFixture({ id: "a4" }),
      ],
    });
    const update = new UpdateOffice(...world.deps);
    expect(await update.execute("office-1", { seats: 3 })).toMatchObject({
      error: { code: "seats_below_headcount" },
    });
    expect(await update.execute("office-1", { seats: 4 })).toMatchObject({ ok: true });
  });

  describe("dossier de travail et tâche en cours", () => {
    const setup = async (status: "todo" | "in_progress") => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        tasks: [taskFixture({ status })],
      });
      return world;
    };

    it("refuse de changer le dossier avec une tâche in_progress (task_in_progress)", async () => {
      const world = await setup("in_progress");
      const result = await new UpdateOffice(...world.deps).execute("office-1", {
        workingDirectory: "autre",
      });
      expect(result).toMatchObject({ error: { code: "task_in_progress" } });
      expect(world.uow.snapshot().offices[0]?.workingDirectory).toBe("open-space");
    });

    it("accepte le même dossier, un autre champ, ou une tâche seulement à faire", async () => {
      const busy = await setup("in_progress");
      const update = new UpdateOffice(...busy.deps);
      expect(await update.execute("office-1", { workingDirectory: "open-space" })).toMatchObject({
        ok: true,
      });
      expect(await update.execute("office-1", { name: "Neuf" })).toMatchObject({ ok: true });
      const idle = await setup("todo");
      expect(
        await new UpdateOffice(...idle.deps).execute("office-1", { workingDirectory: "autre" }),
      ).toMatchObject({ ok: true, value: { workingDirectory: "autre" } });
    });
  });
});
