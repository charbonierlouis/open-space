import { toolPolicyFor } from "../../domain/tool-policy";
import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { agentFixture } from "../../../../testing/organisation-fixtures";
import * as handlers from "./handlers";
import { createHttpWorld } from "./testing/http-world";

// `POST /api/agents/:id/restriction` (#185) : restreint un agent d'avant #69 (sans liste d'outils permis).

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const call = (path: string, body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

/** Un agent d'avant #69 : l'API ne sait plus en créer (#187), il existe déjà en base. */
const LEGACY_AGENT_ID = "10000000-0000-4000-8000-000000000099";

async function setup(extra: Record<string, unknown> = {}) {
  const world = createHttpWorld({ ids: new UuidSequence() });
  world.companyIdOf("user-test");
  const agentId = LEGACY_AGENT_ID as Id;
  await world.uowFor().run((tx) =>
    tx.agents.save(
      agentFixture({
        id: agentId,
        officeId: null,
        allowedTools: ["Read", "Edit", "Bash"],
        toolApproval: "ask_always",
        ...extra,
      }),
    ),
  );
  const restrict = (body: unknown) =>
    handlers.restrictAgent(call(`/api/agents/${agentId}/restriction`, body), world.deps, {
      agentId,
    });
  return { world, agentId, restrict };
}

describe("POST /api/agents/:agentId/restriction", () => {
  it("restreint un agent non restreint : 200 et l'agent avec ses outils permis", async () => {
    const { restrict } = await setup();
    const response = await restrict({ capabilities: ["read"] });
    expect(response.status).toBe(200);
    expect((await json(response)).agent).toMatchObject({
      requestableTools: [],
      allowedTools: toolPolicyFor(["read"]).allowedTools,
      toolApproval: "auto_read_only",
    });
  });

  it("409 agent_already_restricted pour un agent déjà restreint", async () => {
    const { restrict } = await setup({ requestableTools: [] });
    const response = await restrict({ capabilities: ["read"] });
    expect(response.status).toBe(409);
    expect((await json(response)).error).toMatchObject({ code: "agent_already_restricted" });
  });

  it("une seconde restriction est refusée (409)", async () => {
    const { restrict } = await setup();
    expect((await restrict({ capabilities: ["read", "edit"] })).status).toBe(200);
    expect((await restrict({ capabilities: ["read"] })).status).toBe(409);
  });

  it("422 pour une liste vide : au moins une capacité, comme à l'embauche", async () => {
    const { restrict } = await setup();
    const response = await restrict({ capabilities: [] });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ field: "capabilities" });
  });

  it("422 pour une capacité inconnue ou en double, 400 si le corps est mal formé", async () => {
    const { restrict } = await setup();
    const unknown = await restrict({ capabilities: ["teleport"] });
    expect(unknown.status).toBe(422);
    expect((await json(unknown)).error).toMatchObject({ field: "capabilities" });
    expect((await restrict({ capabilities: ["read", "read"] })).status).toBe(422);
    expect((await restrict({})).status).toBe(400);
    expect((await restrict({ capabilities: ["read"], extra: 1 })).status).toBe(400);
  });

  it("404 pour un agent inconnu", async () => {
    const { world } = await setup();
    const unknown = "20000000-0000-4000-8000-000000000000";
    const response = await handlers.restrictAgent(
      call(`/api/agents/${unknown}/restriction`, { capabilities: ["read"] }),
      world.deps,
      { agentId: unknown },
    );
    expect(response.status).toBe(404);
  });

  it("401 sans session, l'agent reste non restreint", async () => {
    const { world, agentId, restrict } = await setup();
    world.currentUser.signOut();
    const response = await restrict({ capabilities: ["read"] });
    expect(response.status).toBe(401);
    world.currentUser.signIn("user-test");
    const agent = (await world.uowFor().run((tx) => tx.agents.get(agentId)))!;
    expect(agent.requestableTools).toBeUndefined();
  });

  it("404 pour l'agent d'une autre entreprise, qui reste intact", async () => {
    const { world, agentId, restrict } = await setup();
    world.companyIdOf("user-b");
    world.currentUser.signIn("user-b");
    expect((await restrict({ capabilities: ["read"] })).status).toBe(404);
    world.currentUser.signIn("user-test");
    const agent = (await world.uowFor().run((tx) => tx.agents.get(agentId)))!;
    expect(agent.requestableTools).toBeUndefined();
  });

  it("409 pour le CEO (agent système) : aucune restriction", async () => {
    const { world } = await setup();
    const ceo = await world.seedCeo();
    const response = await handlers.restrictAgent(
      call(`/api/agents/${ceo.agent.id}/restriction`, { capabilities: ["read"] }),
      world.deps,
      { agentId: ceo.agent.id },
    );
    expect(response.status).toBe(409);
  });
});
