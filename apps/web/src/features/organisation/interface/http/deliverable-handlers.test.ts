import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import { MAX_DELIVERABLE_PAGE_SIZE } from "../../application/list-deliverables";
import type { TaskDeliverable } from "../../domain/deliverable";
import { listDeliverables } from "./handlers";
import { createHttpWorld } from "./testing/http-world";

const OFFICE = "10000000-0000-4000-8000-000000000001";
const AGENT = "10000000-0000-4000-8000-000000000002";
const TASK = "10000000-0000-4000-8000-000000000003";
const OTHER = "20000000-0000-4000-8000-000000000000";
const D1 = "30000000-0000-4000-8000-000000000001";
const D2 = "30000000-0000-4000-8000-000000000002";

const call = (query = "") =>
  new Request(`http://localhost:3000/api/deliverables${query}`, {
    headers: { host: "localhost:3000" },
  });

const deliverable = (override: Partial<TaskDeliverable>): TaskDeliverable => ({
  id: D1,
  taskId: TASK,
  agentId: AGENT,
  officeId: OFFICE,
  workingDirectory: "open-space",
  path: "plan.md",
  kind: "markdown",
  title: "Plan",
  bytes: 10,
  origin: "created",
  createdAt: 1,
  ...override,
});

async function setup() {
  const world = createHttpWorld();
  await world.uowFor().run(async (tx) => {
    await tx.offices.save(officeFixture({ id: OFFICE }));
    await tx.agents.save(agentFixture({ id: AGENT, officeId: OFFICE }));
    await tx.tasks.save(taskFixture({ id: TASK, officeId: OFFICE, agentId: AGENT }));
    await tx.deliverables.saveAll([
      deliverable({ id: D1, path: "plan.md", createdAt: 1 }),
      deliverable({ id: D2, path: "m.html", kind: "html", title: "Maquette", createdAt: 2 }),
    ]);
  });
  const get = async (query = "") => {
    const response = await listDeliverables(call(query), world.deps);
    return { response, json: (await response.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { world, get };
}

describe("GET /api/deliverables", () => {
  it("renvoie les métadonnées, du plus récent au plus ancien, sans contenu", async () => {
    const { get } = await setup();
    const { response, json } = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(json.nextOffset).toBeNull();
    expect(json.deliverables).toEqual([
      {
        id: D2,
        taskId: TASK,
        agentId: AGENT,
        officeId: OFFICE,
        workingDirectory: "open-space",
        path: "m.html",
        kind: "html",
        title: "Maquette",
        bytes: 10,
        origin: "created",
        createdAt: 2,
      },
      expect.objectContaining({ id: D1 }),
    ]);
  });

  it("filtre par bureau, type, tâche, agent et recherche", async () => {
    const { get } = await setup();
    const ids = async (query: string) =>
      (await get(query)).json.deliverables.map((d: { id: string }) => d.id);
    expect(await ids("?kind=html")).toEqual([D2]);
    expect(await ids("?q=plan")).toEqual([D1]);
    expect(await ids(`?officeId=${OFFICE}&taskId=${TASK}&agentId=${AGENT}`)).toEqual([D2, D1]);
    expect(await ids(`?officeId=${OTHER}`)).toEqual([]);
  });

  it("pagine : limit, offset et nextOffset", async () => {
    const { get } = await setup();
    const first = await get("?limit=1");
    expect(first.json.deliverables).toHaveLength(1);
    expect(first.json.nextOffset).toBe(1);
    const second = await get("?limit=1&offset=1");
    expect(second.json.deliverables.map((d: { id: string }) => d.id)).toEqual([D1]);
    expect(second.json.nextOffset).toBeNull();
  });

  // Forme refusée par le schéma : 400 ; bornes métier refusées par le cas d'usage : 422.
  it.each([
    ["type inconnu", "?kind=exe", 400, "bad_request"],
    ["limite non numérique", "?limit=abc", 400, "bad_request"],
    ["paramètre inconnu (aucun contenu)", "?content=1", 400, "bad_request"],
    ["recherche trop longue", `?q=${"a".repeat(201)}`, 400, "bad_request"],
    ["limite hors bornes", `?limit=${MAX_DELIVERABLE_PAGE_SIZE + 1}`, 422, "invalid"],
    ["limite nulle", "?limit=0", 422, "invalid"],
  ])("refuse : %s", async (_name, query, status, code) => {
    const { get } = await setup();
    const { response, json } = await get(query);
    expect(response.status).toBe(status);
    expect(json.error.code).toBe(code);
  });

  it("sans session : 401", async () => {
    const { world, get } = await setup();
    world.currentUser.signOut();
    expect((await get()).response.status).toBe(401);
  });
});
