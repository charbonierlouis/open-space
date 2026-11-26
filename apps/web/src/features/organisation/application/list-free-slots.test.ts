import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ListFreeSlots } from "./list-free-slots";

describe("ListFreeSlots", () => {
  it("étage vide : seule l'origine est proposée", async () => {
    const world = createOrganisationWorld();
    expect(await new ListFreeSlots(world.uow).execute()).toEqual({
      ok: true,
      value: [{ x: 0, y: 0 }],
    });
  });

  it("liste les cellules voisines libres des bureaux existants", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [officeFixture(), officeFixture({ id: "b", slot: { x: 1, y: 0 } })],
    });
    const result = await new ListFreeSlots(world.uow).execute();
    expect(result).toEqual({
      ok: true,
      value: [
        { x: 0, y: -1 },
        { x: -1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: -1 },
        { x: 2, y: 0 },
        { x: 1, y: 1 },
      ],
    });
  });
});
