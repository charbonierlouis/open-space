import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { recordLocks } from "../../../testing/lock-recorder";
import { AddBreakRoom, GetBreakRoom, RemoveBreakRoom } from "./break-room";
import { ListFreeSlots } from "./list-free-slots";
import { OpenOffice } from "./open-office";

const EAST = { x: 1, y: 0 };

async function setup() {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture()] });
  return {
    ...world,
    add: new AddBreakRoom(world.uow, world.clock),
    get: new GetBreakRoom(world.uow),
    remove: new RemoveBreakRoom(world.uow),
  };
}

const draft = (slot: { x: number; y: number }) => ({
  name: "Annexe",
  workingDirectory: "annexe",
  seats: 3,
  slot,
});

describe("salle de pause (#250)", () => {
  it("aucune au départ ; ajoutée, elle est relue ; supprimée, elle disparaît", async () => {
    const { add, get, remove } = await setup();
    expect(await get.execute()).toEqual({ ok: true, value: null });
    expect(await add.execute(EAST)).toEqual({ ok: true, value: { slot: EAST, createdAt: 1_000 } });
    expect(await get.execute()).toMatchObject({ value: { slot: EAST } });
    expect((await remove.execute()).ok).toBe(true);
    expect(await get.execute()).toEqual({ ok: true, value: null });
  });

  it("supprimer une salle absente réussit : elle n'est plus là, c'est ce qui était demandé", async () => {
    const { remove } = await setup();
    expect((await remove.execute()).ok).toBe(true);
  });

  it("deux ajouts simultanés : un seul réussit", async () => {
    const { add } = await setup();
    const results = await Promise.all([add.execute(EAST), add.execute({ x: -1, y: 0 })]);
    expect(results.map((result) => (result.ok ? "ok" : result.error.code)).sort()).toEqual([
      "break_room_exists",
      "ok",
    ]);
  });

  it("un bureau et la salle visent la même cellule en même temps : un seul l'obtient", async () => {
    const { add, uow, ids, clock } = await setup();
    const results = await Promise.all([
      add.execute(EAST),
      new OpenOffice(uow, ids, clock).execute(draft(EAST)),
    ]);
    expect(results.map((result) => (result.ok ? "ok" : result.error.code)).sort()).toEqual([
      "ok",
      "slot_taken",
    ]);
  });

  it("l'ajout prend le verrou de création des bureaux", async () => {
    const { uow, clock } = await setup();
    const log: string[] = [];
    await new AddBreakRoom(recordLocks(uow, log), clock).execute(EAST);
    expect(log).toEqual(["creation"]);
  });

  it("sa cellule n'est plus proposée, ses voisines le sont ; supprimée, elle redevient libre", async () => {
    const { add, remove, uow } = await setup();
    const free = async () => {
      const slots = await new ListFreeSlots(uow).execute();
      return slots.ok ? slots.value : [];
    };
    await add.execute(EAST);
    expect(await free()).not.toContainEqual(EAST);
    expect(await free()).toContainEqual({ x: 2, y: 0 });
    await remove.execute();
    expect(await free()).toContainEqual(EAST);
  });
});
