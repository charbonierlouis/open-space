import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// Tâches confiées à un groupe (#415) : `groupId` de `POST /api/tasks` et `PATCH /api/tasks/:id`.

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const call = (path: string, method: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: { host: "localhost:3000", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup() {
  const world = createHttpWorld({ ids: new UuidSequence() });
  const { deps } = world;
  world.companyIdOf("user-a");
  world.companyIdOf("user-b");
  world.currentUser.signIn("user-a");
  const office = await json(
    await handlers.createOffice(
      call("/api/offices", "POST", { name: "Tech", workingDirectory: "tech", seats: 3 }),
      deps,
    ),
  );
  const officeId = office.office.id as Id;
  const hired = await json(
    await handlers.createAgent(
      call("/api/agents", "POST", {
        name: "Ada",
        role: "Dev",
        systemPrompt: "",
        capabilities: ["read"],
        model: "",
        appearance: { color: "#112233" },
        officeId,
      }),
      deps,
    ),
  );
  const agentId = hired.agent.id as Id;
  const made = await json(
    await handlers.createAgentGroup(
      call(`/api/offices/${officeId}/groups`, "POST", { name: "Devs", memberIds: [agentId] }),
      deps,
      { officeId },
    ),
  );
  const groupId = made.group.id as Id;
  const create = (body: object, office: Id = officeId) =>
    handlers.createTask(
      call("/api/tasks", "POST", { officeId: office, title: "T", description: "", ...body }),
      deps,
    );
  const update = (taskId: Id, body: object) =>
    handlers.updateTask(call(`/api/tasks/${taskId}`, "PATCH", body), deps, { taskId });
  const removeGroup = () =>
    handlers.deleteAgentGroup(call(`/api/groups/${groupId}`, "DELETE"), deps, { groupId });
  return { world, deps, agentId, groupId, create, update, removeGroup };
}

describe("tâches d'un groupe : routes", () => {
  it("crée pour un groupe, confie à un agent, puis de nouveau au groupe", async () => {
    const { agentId, groupId, create, update } = await setup();
    const response = await create({ groupId });
    expect(response.status).toBe(201);
    const { task } = await json(response);
    expect(task).toMatchObject({ status: "todo", agentId: null, groupId });
    expect(await json(await update(task.id, { agentId }))).toMatchObject({
      task: { agentId, groupId: null },
    });
    expect(await json(await update(task.id, { groupId }))).toMatchObject({
      task: { agentId: null, groupId },
    });
    expect(await json(await update(task.id, { agentId: null }))).toMatchObject({
      task: { status: "backlog", groupId: null },
    });
  });

  it("un agent et un groupe à la fois : 400", async () => {
    const { agentId, groupId, create, update } = await setup();
    expect((await create({ agentId, groupId })).status).toBe(400);
    const { task } = await json(await create({}));
    expect((await update(task.id, { agentId, groupId })).status).toBe(400);
  });

  it("supprimer le groupe d'une tâche ouverte : 409", async () => {
    const { groupId, create, removeGroup } = await setup();
    await create({ groupId });
    const refused = await removeGroup();
    expect(refused.status).toBe(409);
    expect((await json(refused)).error.code).toBe("group_has_open_tasks");
  });

  it("le groupe d'un autre compte est introuvable", async () => {
    const { world, deps, groupId, create } = await setup();
    world.currentUser.signIn("user-b");
    const mine = await json(
      await handlers.createOffice(
        call("/api/offices", "POST", { name: "B", workingDirectory: "b", seats: 3 }),
        deps,
      ),
    );
    const stolen = await create({ groupId }, mine.office.id);
    expect(stolen.status).toBe(422);
    expect((await json(stolen)).error.code).toBe("unknown_reference");
  });
});
