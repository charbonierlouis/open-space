import { describe, expect, it } from "vitest";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { GetOffice } from "./get-office";
import { ListOffices } from "./list-offices";

describe("ListOffices / GetOffice", () => {
  it("liste les bureaux dans l'ordre de création", async () => {
    const world = createOrganisationWorld();
    await world.put({
      offices: [
        officeFixture({ id: "a" }),
        officeFixture({ id: "b", createdAt: 2, slot: { x: 1, y: 0 } }),
      ],
    });
    const result = await new ListOffices(world.uow).execute();
    expect(result.ok && result.value.map((o) => o.id)).toEqual(["a", "b"]);
  });

  it("renvoie un bureau, ou not_found", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const get = new GetOffice(world.uow);
    expect(await get.execute("office-1")).toMatchObject({ ok: true, value: { id: "office-1" } });
    expect(await get.execute("absent")).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});
