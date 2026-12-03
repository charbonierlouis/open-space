import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
} from "../../../../testing/organisation-fixtures";
import { FakeClock } from "../../../../testing/fake-clock";
import * as handlers from "./handlers";
import { RATE_LIMITS } from "./rate-limit-policy";
import { createHttpWorld } from "./testing/http-world";

// Répartition par le CEO (#88), côté serveur : équipe lue par le navigateur et décision appliquée.

const WEB = "10000000-0000-4000-8000-000000000001";
const CAMILLE = "10000000-0000-4000-8000-000000000002";
const BOB = "10000000-0000-4000-8000-000000000003";
const TASK = "10000000-0000-4000-8000-000000000004";
const UNKNOWN = "20000000-0000-4000-8000-000000000000";

const request = (method: string, path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

type Json = Record<string, unknown>;
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null;
const json = async (response: Response): Promise<Json> => {
  const body: unknown = await response.json();
  if (!isJson(body)) throw new Error("Corps JSON inattendu.");
  return body;
};
/** Lit une clé d'un objet JSON inconnu (`undefined` si ce n'en est pas un). */
const field = (value: unknown, key: string): unknown => (isJson(value) ? value[key] : undefined);

async function setup() {
  const world = createHttpWorld({ clock: new FakeClock(5_000) });
  const ceo = await world.seedCeo();
  await world.uowFor().run(async (tx) => {
    await tx.offices.save(
      officeFixture({
        id: WEB,
        name: "Studio Web",
        workingDirectory: "site",
        slot: { x: 1, y: 0 },
      }),
    );
    await tx.agents.save(
      agentFixture({ id: CAMILLE, name: "Camille", role: "Dev front", officeId: WEB }),
    );
    await tx.agents.save(agentFixture({ id: BOB, name: "Bob", role: "Dev back", officeId: WEB }));
    await tx.tasks.save(
      taskFixture({
        id: TASK,
        title: "Corriger le bouton",
        officeId: ceo.office.id,
        agentId: ceo.agent.id,
        status: "todo",
      }),
    );
  });
  const assign = (body: unknown, id: string = TASK) =>
    handlers.assignTaskFromCeo(
      request("POST", `/api/tasks/${id}/ceo-assignment`, body),
      world.deps,
      {
        taskId: id,
      },
    );
  const team = () => handlers.getCeoTeam(request("GET", "/api/ceo/team"), world.deps);
  return { world, ceo, assign, team };
}

describe("GET /api/ceo/team", () => {
  it("renvoie l'équipe au format CeoTeamMember, sans le CEO, avec busy", async () => {
    const { world, team } = await setup();
    await world
      .uowFor()
      .run((tx) =>
        tx.tasks.save(
          taskFixture({ id: "other", officeId: WEB, agentId: BOB, status: "in_progress" }),
        ),
      );
    const response = await team();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await json(response)).team).toEqual([
      {
        agentId: CAMILLE,
        name: "Camille",
        role: "Dev front",
        officeId: WEB,
        officeName: "Studio Web",
        project: "site",
        busy: false,
      },
      {
        agentId: BOB,
        name: "Bob",
        role: "Dev back",
        officeId: WEB,
        officeName: "Studio Web",
        project: "site",
        busy: true,
      },
    ]);
  });

  it("équipe vide : liste vide (le CEO suggérera une embauche)", async () => {
    const world = createHttpWorld();
    await world.seedCeo();
    const response = await handlers.getCeoTeam(request("GET", "/api/ceo/team"), world.deps);
    expect((await json(response)).team).toEqual([]);
  });

  it("limité par la limitation de débit standard", async () => {
    const { team } = await setup();
    let last = 200;
    for (let i = 0; i <= RATE_LIMITS.standard.limit; i += 1) last = (await team()).status;
    expect(last).toBe(429);
  });
});

describe("POST /api/tasks/:id/ceo-assignment", () => {
  const decision = { agentId: CAMILLE, reason: "Elle fait le front." };

  it("sans source : la trace dit « ceo » ; avec « user » : « user »", async () => {
    const byCeo = await setup();
    const first = await json(await byCeo.assign(decision));
    expect(field(field(first, "task"), "ceoDecision")).toMatchObject({ source: "ceo" });
    const byUser = await setup();
    const second = await json(await byUser.assign({ ...decision, source: "user" }));
    expect(field(field(second, "task"), "ceoDecision")).toMatchObject({ source: "user" });
  });

  it("refuse une consigne reformulée avec la source « user » : 422, rien n'est déplacé", async () => {
    const { assign } = await setup();
    const response = await assign({
      ...decision,
      source: "user",
      reformulatedPrompt: "Fais autre chose.",
    });
    expect(response.status).toBe(422);
    expect(field(await json(response), "error")).toMatchObject({ field: "reformulatedPrompt" });
  });

  it("refuse une source inconnue : 400", async () => {
    const { assign } = await setup();
    expect((await assign({ ...decision, source: "robot" })).status).toBe(400);
  });

  it("applique la décision : 200 { task } dans le bureau de l'agent, avec la trace", async () => {
    const { assign } = await setup();
    const response = await assign({ ...decision, reformulatedPrompt: "Corrige le bouton mobile." });
    expect(response.status).toBe(200);
    expect((await json(response)).task).toMatchObject({
      id: TASK,
      officeId: WEB,
      agentId: CAMILLE,
      status: "todo",
      ceoDecision: {
        agentId: CAMILLE,
        reason: "Elle fait le front.",
        reformulatedPrompt: "Corrige le bouton mobile.",
        decidedAt: 5_000,
      },
    });
  });

  it("la tâche confiée est ensuite réservée par la répartition", async () => {
    const { assign, world } = await setup();
    await assign(decision);
    const dispatched = await handlers.dispatchTasks(
      request("POST", "/api/tasks/dispatch", { capacity: 5 }),
      world.deps,
    );
    const assignments = field(await json(dispatched), "assignments");
    if (!Array.isArray(assignments)) throw new Error("Affectations attendues.");
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({ taskId: TASK, agent: { id: CAMILLE } });
  });

  it("rejouée : 200 et même tâche, sans nouvelle entrée de journal", async () => {
    const { assign, world } = await setup();
    const first = await json(await assign(decision));
    const again = await assign({ ...decision, reason: "Autre." });
    expect(again.status).toBe(200);
    expect((await json(again)).task).toEqual(first.task);
    const entries = world.memory
      .state(world.companyIdOf("user-test"))
      .activity.filter((e) => e.kind === "task.delegated");
    expect(entries).toHaveLength(1);
  });

  it("refus métier : agent inconnu 422, CEO 422, tâche pas au CEO 409", async () => {
    const { assign, ceo } = await setup();
    expect((await assign({ ...decision, agentId: UNKNOWN })).status).toBe(422);
    const self = await assign({ ...decision, agentId: ceo.agent.id });
    expect(self.status).toBe(422);
    expect((await json(await assign({ ...decision, reason: "  " }))).error).toMatchObject({
      code: "invalid",
      field: "reason",
    });
    await assign(decision);
    const other = await assign({ agentId: BOB, reason: "Plutôt lui." });
    expect(other.status).toBe(409);
    expect(field((await json(other)).error, "code")).toBe("task_not_with_ceo");
  });

  it("tâche inconnue ou identifiant illisible : 404", async () => {
    const { assign } = await setup();
    expect((await assign(decision, UNKNOWN)).status).toBe(404);
    expect((await assign(decision, "pas-un-uuid")).status).toBe(404);
  });

  it.each([
    [{}],
    [{ agentId: CAMILLE }],
    [{ reason: "x" }],
    [{ ...{ agentId: CAMILLE, reason: "x" }, kind: "hire" }],
    [{ agentId: 3, reason: "x" }],
    [{ agentId: "pas-un-uuid", reason: "x" }],
    [{ agentId: CAMILLE, reason: "x", reformulatedPrompt: 3 }],
  ])("forme invalide %j : 400, rien n'est écrit", async (body) => {
    const { assign, world } = await setup();
    expect((await assign(body)).status).toBe(400);
    const stored = (await world.uowFor().run((tx) => tx.tasks.get(TASK)))!;
    expect(stored.agentId).not.toBe(CAMILLE);
  });
});
