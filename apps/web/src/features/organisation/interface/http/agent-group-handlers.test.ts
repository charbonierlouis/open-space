import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { engageCeo, openCeoOffice } from "../../domain/ceo";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// Groupes d'agents (#413) : `/api/offices/:officeId/groups` et `/api/groups/:groupId`.

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const UNKNOWN = "20000000-0000-4000-8000-000000000000";

function call(path: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup() {
  const world = createHttpWorld({ ids: new UuidSequence() });
  const { deps } = world;
  const openOffice = async (name: string) =>
    (
      await json(
        await handlers.createOffice(
          call("/api/offices", "POST", { name, workingDirectory: name.toLowerCase(), seats: 3 }),
          deps,
        ),
      )
    ).office.id as Id;
  const hire = async (name: string, officeId: Id) =>
    (
      await json(
        await handlers.createAgent(
          call("/api/agents", "POST", {
            name,
            role: "Dev",
            systemPrompt: "",
            capabilities: ["read"],
            model: "",
            appearance: { color: "#112233" },
            officeId,
          }),
          deps,
        ),
      )
    ).agent.id as Id;
  world.companyIdOf("user-a");
  world.companyIdOf("user-b");
  world.currentUser.signIn("user-a");
  const officeId = await openOffice("Tech");
  const otherOffice = await openOffice("Data");
  const ada = await hire("Ada", officeId);
  const bob = await hire("Bob", officeId);
  const eve = await hire("Eve", otherOffice);
  const create = (body: unknown, office: string = officeId) =>
    handlers.createAgentGroup(call(`/api/offices/${office}/groups`, "POST", body), deps, {
      officeId: office,
    });
  const list = (office: string = officeId) =>
    handlers.listAgentGroups(call(`/api/offices/${office}/groups`), deps, { officeId: office });
  const update = (groupId: string, body: unknown) =>
    handlers.updateAgentGroup(call(`/api/groups/${groupId}`, "PATCH", body), deps, { groupId });
  const remove = (groupId: string) =>
    handlers.deleteAgentGroup(call(`/api/groups/${groupId}`, "DELETE"), deps, { groupId });
  return { world, deps, officeId, ada, bob, eve, openOffice, hire, create, list, update, remove };
}

describe("groupes d'agents : routes", () => {
  it("GET /api/groups : les groupes de tous les bureaux, jamais ceux d'une autre entreprise", async () => {
    const { world, deps, ada, eve, openOffice, create } = await setup();
    const third = await openOffice("Vide");
    await create({ name: "Devs", memberIds: [ada] });
    await create({ name: "Autres", memberIds: [] }, third);
    const all = () => handlers.listAllAgentGroups(call("/api/groups"), deps);
    const listed = await all();
    expect(listed.status).toBe(200);
    expect(await json(listed)).toMatchObject({
      groups: [
        { name: "Devs", memberIds: [ada] },
        { name: "Autres", memberIds: [] },
      ],
    });
    void eve;
    world.currentUser.signIn("user-b");
    expect(await json(await all())).toEqual({ groups: [] });
  });

  it("crée (201), relit, modifie (200) puis supprime (204)", async () => {
    const { officeId, ada, bob, create, list, update, remove } = await setup();
    const created = await create({ name: "Devs", memberIds: [bob] });
    expect(created.status).toBe(201);
    const { group } = await json(created);
    expect(created.headers.get("location")).toBe(`/api/groups/${group.id}`);
    expect(Object.keys(group).sort()).toEqual(
      ["createdAt", "id", "memberIds", "name", "officeId", "updatedAt"].sort(),
    );
    expect(group).toMatchObject({ officeId, name: "Devs", memberIds: [bob] });

    const updated = await update(group.id, { name: "Développeurs", memberIds: [ada, bob] });
    expect(updated.status).toBe(200);
    expect(await json(updated)).toMatchObject({
      group: { name: "Développeurs", memberIds: [bob, ada] },
    });
    expect(await json(await list())).toMatchObject({
      groups: [{ id: group.id, name: "Développeurs", memberIds: [bob, ada] }],
    });

    expect((await remove(group.id)).status).toBe(204);
    expect(await json(await list())).toEqual({ groups: [] });
  });

  it("nom vide (422), nom pris (409), agent d'un autre bureau (422), CEO (409), agent inconnu (422)", async () => {
    const { world, eve, create } = await setup();
    await create({ name: "Devs", memberIds: [] });
    const ceo = "10000000-0000-4000-8000-000000000001";
    const ceoOffice = openCeoOffice({ id: "10000000-0000-4000-8000-000000000002", now: 1 }, []);
    if (!ceoOffice.ok) throw new Error(ceoOffice.error.message);
    await world.uowFor("user-a").run(async (tx) => {
      await tx.offices.save({ ...ceoOffice.value, slot: { x: 9, y: 9 } });
      await tx.agents.save(engageCeo({ id: ceo, now: 1 }, ceoOffice.value));
    });
    const outcome = async (body: unknown) => {
      const response = await create(body);
      return [response.status, (await json(response)).error.code];
    };
    expect(await outcome({ name: " ", memberIds: [] })).toEqual([422, "invalid"]);
    expect(await outcome({ name: "DEVS", memberIds: [] })).toEqual([409, "group_name_taken"]);
    expect(await outcome({ name: "X", memberIds: [eve] })).toEqual([422, "agent_not_in_office"]);
    expect(await outcome({ name: "X", memberIds: [ceo] })).toEqual([409, "ceo_locked"]);
    expect(await outcome({ name: "X", memberIds: [UNKNOWN] })).toEqual([422, "unknown_reference"]);
    expect(world.uowFor("user-a").snapshot().agentGroups).toHaveLength(1);
  });

  it("une modification vide ou un membre qui n'est pas un UUID : 400", async () => {
    const { create, update } = await setup();
    const { group } = await json(await create({ name: "Devs", memberIds: [] }));
    expect((await update(group.id, {})).status).toBe(400);
    expect((await update(group.id, { memberIds: ["x"] })).status).toBe(400);
  });

  it("un autre compte ne voit, ne modifie ni ne supprime rien, et n'ajoute pas l'agent d'autrui", async () => {
    const { world, ada, officeId, openOffice, create, list, update, remove } = await setup();
    const { group } = await json(await create({ name: "Devs", memberIds: [ada] }));
    world.currentUser.signIn("user-b");
    expect((await list()).status).toBe(404);
    expect((await create({ name: "Pirates", memberIds: [] })).status).toBe(404);
    expect((await update(group.id, { name: "Piraté" })).status).toBe(404);
    expect((await remove(group.id)).status).toBe(404);
    const mine = await openOffice("Chez B");
    const stolen = await create({ name: "Vol", memberIds: [ada] }, mine);
    expect(stolen.status).toBe(422);
    expect((await json(stolen)).error.code).toBe("unknown_reference");
    world.currentUser.signIn("user-a");
    expect(await json(await list(officeId))).toMatchObject({
      groups: [{ name: "Devs", memberIds: [ada] }],
    });
  });
});
