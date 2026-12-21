import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { IdGenerator } from "../../application/ports";
import { FakeClock } from "../../../../testing/fake-clock";
import { createHttpWorld } from "./testing/http-world";
import type { OrganisationHttpDeps } from "./deps";
import * as handlers from "./handlers";

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const call = (path: string, method = "GET", body?: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

async function setup() {
  const world = createHttpWorld({ ids: new UuidSequence(), clock: new FakeClock(1_000) });
  const deps: OrganisationHttpDeps = world.deps;
  const opened = await handlers.createOffice(
    call("/api/offices", "POST", { name: "Bureau", workingDirectory: "p", seats: 3 }),
    deps,
  );
  const officeId = (await json(opened)).office.id as Id;
  return { deps, officeId, world };
}

describe("POST /api/agents avec un profil (#299)", () => {
  it("construit la fiche côté serveur et expose profileId, en création comme en liste", async () => {
    const { deps, officeId } = await setup();
    const response = await handlers.createAgent(
      call("/api/agents", "POST", { profileId: "reviewer", officeId }),
      deps,
    );
    expect(response.status).toBe(201);
    const { agent } = await json(response);
    expect(agent).toMatchObject({ profileId: "reviewer", role: "Code reviewer", officeId });
    const list = await json(
      await handlers.listAgents(call(`/api/agents?officeId=${officeId}`), deps),
    );
    expect(list.agents).toMatchObject([{ id: agent.id, profileId: "reviewer" }]);
  });

  it("refuse un profil déjà embauché : 409 profile_already_hired, aucun agent créé", async () => {
    const { deps, officeId } = await setup();
    const body = { profileId: "reviewer", officeId };
    await handlers.createAgent(call("/api/agents", "POST", body), deps);
    const second = await handlers.createAgent(call("/api/agents", "POST", body), deps);
    expect(second.status).toBe(409);
    expect((await json(second)).error).toMatchObject({ code: "profile_already_hired" });
    const list = await json(
      await handlers.listAgents(call(`/api/agents?officeId=${officeId}`), deps),
    );
    expect(list.agents).toHaveLength(1);
  });

  it("refuse un profil inconnu (422) et ne laisse pas passer une fiche mêlée à un profil", async () => {
    const { deps, officeId } = await setup();
    const unknown = await handlers.createAgent(
      call("/api/agents", "POST", { profileId: "inconnu", officeId }),
      deps,
    );
    expect(unknown.status).toBe(422);
    const mixed = await handlers.createAgent(
      call("/api/agents", "POST", {
        profileId: "reviewer",
        officeId,
        name: "Intrus",
        role: "x",
        systemPrompt: "",
        capabilities: ["read"],
        model: "",
        appearance: { color: "#112233" },
      }),
      deps,
    );
    expect(mixed.status).toBe(400);
  });

  it("un agent créé sans profil (fiche libre) a profileId null", async () => {
    const { deps, officeId } = await setup();
    const response = await handlers.createAgent(
      call("/api/agents", "POST", {
        name: "Ada",
        role: "Développeuse",
        systemPrompt: "",
        capabilities: ["read"],
        model: "",
        appearance: { color: "#112233" },
        officeId,
      }),
      deps,
    );
    expect((await json(response)).agent).toMatchObject({ profileId: null });
  });
});
