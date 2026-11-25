import { describe, expect, it } from "vitest";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { OpenOffice } from "./open-office";

const input = { name: "Siège", workingDirectory: "./siege/", seats: 4 };

describe("OpenOffice", () => {
  it("crée le bureau et journalise office.opened dans la même unité de travail", async () => {
    const world = createOrganisationWorld();
    const result = await new OpenOffice(...world.deps).execute(input);
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", name: "Siège", workingDirectory: "siege", seats: 4, createdAt: 1000 },
    });
    const snapshot = world.uow.snapshot();
    expect(snapshot.offices).toHaveLength(1);
    expect(snapshot.activity).toMatchObject([
      { id: "id-2", kind: "office.opened", officeId: "id-1", at: 1000 },
    ]);
  });

  it("refuse une entrée invalide sans rien écrire", async () => {
    const world = createOrganisationWorld();
    const result = await new OpenOffice(...world.deps).execute({ ...input, seats: 2 });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "seats" } });
    expect(world.uow.snapshot()).toEqual({ offices: [], agents: [], tasks: [], activity: [] });
  });
});
