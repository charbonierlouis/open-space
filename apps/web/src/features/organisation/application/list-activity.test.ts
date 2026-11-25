import { describe, expect, it } from "vitest";
import { activityFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ListActivity } from "./list-activity";

const setup = async () => {
  const world = createOrganisationWorld();
  await world.uow.run(async ({ activity }) => {
    for (const n of [1, 2, 3, 4, 5]) {
      await activity.append(
        activityFixture({ id: `e${n}`, at: n * 10, officeId: n % 2 ? "o1" : "o2" }),
      );
    }
  });
  return world;
};

describe("ListActivity", () => {
  it("renvoie la première page antichronologique avec un curseur", async () => {
    const world = await setup();
    const result = await new ListActivity(world.uow).execute({ limit: 2 });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.value.entries.map((e) => e.id)).toEqual(["e5", "e4"]);
    expect(result.value.nextCursor).toBe("e4");
  });

  it("suit le curseur jusqu'à la dernière page (nextCursor null)", async () => {
    const world = await setup();
    const list = new ListActivity(world.uow);
    const second = await list.execute({ limit: 2, before: "e4" });
    expect(second.ok && second.value.entries.map((e) => e.id)).toEqual(["e3", "e2"]);
    const last = await list.execute({ limit: 2, before: "e2" });
    expect(last).toMatchObject({ ok: true, value: { nextCursor: null } });
    expect(last.ok && last.value.entries.map((e) => e.id)).toEqual(["e1"]);
  });

  it("n'a pas de curseur quand tout tient dans la page", async () => {
    const world = await setup();
    const result = await new ListActivity(world.uow).execute({ limit: 5 });
    expect(result).toMatchObject({ ok: true, value: { nextCursor: null } });
  });

  it("filtre par bureau", async () => {
    const world = await setup();
    const result = await new ListActivity(world.uow).execute({ officeId: "o2", limit: 10 });
    expect(result.ok && result.value.entries.map((e) => e.id)).toEqual(["e4", "e2"]);
  });

  it.each([0, -1, 101, 1.5, Number.NaN])("refuse la limite %s", async (limit) => {
    const world = await setup();
    expect(await new ListActivity(world.uow).execute({ limit })).toMatchObject({
      error: { code: "invalid", field: "limit" },
    });
  });

  it("accepte la limite maximale de 100", async () => {
    const world = await setup();
    expect(await new ListActivity(world.uow).execute({ limit: 100 })).toMatchObject({ ok: true });
  });
});
