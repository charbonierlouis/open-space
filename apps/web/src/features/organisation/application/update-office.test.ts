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

  it("modifie l'ambiance sans toucher à l'emplacement", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture({ slot: { x: 2, y: 1 } })] });
    const result = await new UpdateOffice(...world.deps).execute("office-1", {
      ambiance: "garden",
    });
    expect(result).toMatchObject({ ok: true, value: { ambiance: "garden", slot: { x: 2, y: 1 } } });
    expect(world.uow.snapshot().offices[0]).toMatchObject({
      ambiance: "garden",
      slot: { x: 2, y: 1 },
    });
  });

  it("refuse une ambiance inconnue sans rien écrire", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    expect(
      await new UpdateOffice(...world.deps).execute("office-1", { ambiance: "marbre" }),
    ).toMatchObject({ error: { code: "invalid", field: "ambiance" } });
    expect(world.uow.snapshot().offices[0]?.ambiance).toBe("light_wood");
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

  describe("dossier de travail figé tant qu'une tâche est engagée", () => {
    // Engagée = `in_progress`, ou `todo` avec un agent affecté (elle a pu être envoyée au bridge
    // avec l'ancien dossier avant que `task.started` ne soit relayé).
    const setup = async (task: Parameters<typeof taskFixture>[0]) => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        tasks: [taskFixture(task)],
      });
      return world;
    };

    it.each([
      ["in_progress", { status: "in_progress" as const }],
      ["todo affectée à un agent", { status: "todo" as const, agentId: "agent-1" }],
    ])("refuse de changer le dossier avec une tâche %s (task_in_progress)", async (_, task) => {
      const world = await setup(task);
      const result = await new UpdateOffice(...world.deps).execute("office-1", {
        workingDirectory: "autre",
      });
      expect(result).toMatchObject({ error: { code: "task_in_progress" } });
      expect(world.uow.snapshot().offices[0]?.workingDirectory).toBe("open-space");
    });

    it.each([
      ["todo non affectée", { status: "todo" as const, agentId: null }],
      ["review", { status: "review" as const }],
      ["done", { status: "done" as const }],
    ])("accepte de changer le dossier avec une tâche %s", async (_, task) => {
      const world = await setup(task);
      expect(
        await new UpdateOffice(...world.deps).execute("office-1", { workingDirectory: "autre" }),
      ).toMatchObject({ ok: true, value: { workingDirectory: "autre" } });
    });

    it("accepte le même dossier ou un autre champ malgré une tâche engagée", async () => {
      const busy = await setup({ status: "in_progress" });
      const update = new UpdateOffice(...busy.deps);
      expect(await update.execute("office-1", { workingDirectory: "open-space" })).toMatchObject({
        ok: true,
      });
      expect(await update.execute("office-1", { name: "Neuf" })).toMatchObject({ ok: true });
    });

    it("choisir le projet d'un bureau sans projet n'est pas bloqué par ses tâches en attente (#138)", async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture({ workingDirectory: "" })],
        agents: [agentFixture()],
        tasks: [taskFixture({ status: "todo", agentId: "agent-1" })],
      });
      expect(
        await new UpdateOffice(...world.deps).execute("office-1", { workingDirectory: "boutique" }),
      ).toMatchObject({ ok: true, value: { workingDirectory: "boutique" } });
    });

    it("vider le projet reste refusé avec une tâche engagée (elle partirait au bridge)", async () => {
      const world = await setup({ status: "todo", agentId: "agent-1" });
      expect(
        await new UpdateOffice(...world.deps).execute("office-1", { workingDirectory: "" }),
      ).toMatchObject({ error: { code: "task_in_progress" } });
    });

    it("ne tient compte que des tâches de ce bureau", async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
        agents: [agentFixture({ officeId: "office-2" })],
        tasks: [taskFixture({ officeId: "office-2", status: "in_progress" })],
      });
      expect(
        await new UpdateOffice(...world.deps).execute("office-1", { workingDirectory: "autre" }),
      ).toMatchObject({ ok: true });
    });
  });
});

describe("UpdateOffice : bureau du CEO (#87)", () => {
  it("refuse toute modification du bureau du CEO, sans rien écrire", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture({ id: "office-ceo", kind: "ceo", workingDirectory: "", seats: 6 })],
    });
    for (const changes of [{ name: "Autre" }, { ambiance: "gaming" }, { seats: 4 }] as const) {
      expect(await new UpdateOffice(...world.deps).execute("office-ceo", changes)).toMatchObject({
        ok: false,
        error: { code: "ceo_office_locked" },
      });
    }
    expect(world.uow.snapshot().offices[0]).toMatchObject({
      name: "Open Space",
      ambiance: "light_wood",
    });
  });
});
