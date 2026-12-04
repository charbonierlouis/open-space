import { describe, expect, it } from "vitest";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import {
  agentFixture,
  deliverableFixture,
  officeFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import { MAX_DELIVERABLE_PAGE_SIZE, ListDeliverables } from "./list-deliverables";

const seed = async () => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture(), officeFixture({ id: "office-2", slot: { x: 1, y: 0 } })],
    agents: [agentFixture()],
    tasks: [taskFixture()],
  });
  await world.uow.run((tx) =>
    tx.deliverables.saveAll([
      deliverableFixture({ id: "d1", path: "plan.md", title: "Plan de lancement", createdAt: 10 }),
      deliverableFixture({
        id: "d2",
        path: "maquette.html",
        kind: "html",
        title: "Maquette",
        officeId: "office-2",
        createdAt: 20,
      }),
      deliverableFixture({
        id: "d3",
        path: "data/chiffres.csv",
        kind: "csv",
        title: "Chiffres",
        createdAt: 30,
      }),
    ]),
  );
  return world;
};

const ids = async (world: Awaited<ReturnType<typeof seed>>, query = {}) => {
  const result = await new ListDeliverables(world.uow).execute(query);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.deliverables.map((d) => d.id);
};

describe("ListDeliverables", () => {
  it("liste par date décroissante", async () => {
    expect(await ids(await seed())).toEqual(["d3", "d2", "d1"]);
  });

  it("filtre par bureau, type, tâche et agent", async () => {
    const world = await seed();
    expect(await ids(world, { officeId: "office-2" })).toEqual(["d2"]);
    expect(await ids(world, { kind: "csv" })).toEqual(["d3"]);
    expect(await ids(world, { taskId: "task-1" })).toEqual(["d3", "d2", "d1"]);
    expect(await ids(world, { taskId: "autre" })).toEqual([]);
    expect(await ids(world, { agentId: "agent-1" })).toEqual(["d3", "d2", "d1"]);
    expect(await ids(world, { agentId: "autre" })).toEqual([]);
  });

  it("recherche dans le titre et le chemin, sans casse", async () => {
    const world = await seed();
    expect(await ids(world, { q: "LANCEMENT" })).toEqual(["d1"]);
    expect(await ids(world, { q: "data/" })).toEqual(["d3"]);
    expect(await ids(world, { q: "   " })).toEqual(["d3", "d2", "d1"]);
  });

  it("la recherche traite % et _ comme du texte, pas comme des jokers", async () => {
    const world = await seed();
    expect(await ids(world, { q: "%" })).toEqual([]);
    expect(await ids(world, { q: "_" })).toEqual([]);
  });

  it("pagine avec limit et offset, et annonce la page suivante", async () => {
    const world = await seed();
    const first = await new ListDeliverables(world.uow).execute({ limit: 2 });
    expect(first).toMatchObject({ ok: true, value: { nextOffset: 2 } });
    const second = await new ListDeliverables(world.uow).execute({ limit: 2, offset: 2 });
    expect(second).toMatchObject({ ok: true, value: { nextOffset: null } });
    expect(second.ok && second.value.deliverables.map((d) => d.id)).toEqual(["d1"]);
  });

  it("borne la page par défaut et refuse limit ou offset invalides", async () => {
    const world = await seed();
    const use = new ListDeliverables(world.uow);
    for (const query of [
      { limit: 0 },
      { limit: MAX_DELIVERABLE_PAGE_SIZE + 1 },
      { limit: 1.5 },
      { offset: -1 },
    ]) {
      expect(await use.execute(query)).toMatchObject({ ok: false, error: { code: "invalid" } });
    }
  });

  it("ne renvoie que des métadonnées : aucun champ de contenu", async () => {
    const world = await seed();
    const result = await new ListDeliverables(world.uow).execute({});
    const keys = result.ok ? Object.keys(result.value.deliverables[0]!).sort() : [];
    expect(keys).toEqual(
      [
        "agentId",
        "bytes",
        "createdAt",
        "id",
        "kind",
        "officeId",
        "origin",
        "path",
        "taskId",
        "title",
        "workingDirectory",
      ].sort(),
    );
  });
});
