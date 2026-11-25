import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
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
});
