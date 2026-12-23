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

const UNKNOWN = "20000000-0000-4000-8000-000000000000";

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
  const hired = await handlers.createAgent(
    call("/api/agents", "POST", { profileId: "reviewer", officeId }),
    deps,
  );
  const source = (await json(hired)).agent;
  const body = { officeId, name: "Alice", color: "#3b82f6" };
  const duplicate = (payload: unknown, agentId: string = source.id) =>
    handlers.duplicateAgent(call(`/api/agents/${agentId}/duplicate`, "POST", payload), deps, {
      agentId,
    });
  const agents = async () =>
    (await json(await handlers.listAgents(call("/api/agents"), deps))).agents as unknown[];
  return { officeId, source, body, duplicate, agents };
}

describe("POST /api/agents/:agentId/duplicate (#444)", () => {
  it("crée la copie : 201, Location et agent", async () => {
    const { officeId, source, body, duplicate, agents } = await setup();
    const before = (await agents()).length;
    const response = await duplicate({ ...body, model: "opus", toolAccess: { mode: "inherit" } });
    expect(response.status).toBe(201);
    const { agent } = await json(response);
    expect(response.headers.get("location")).toBe(`/api/agents/${agent.id}`);
    expect(agent).toMatchObject({
      name: "Alice",
      role: source.role,
      profileId: null,
      model: "opus",
      officeId,
      appearance: { color: "#3b82f6" },
    });
    expect(await agents()).toHaveLength(before + 1);
  });

  it.each([
    ["allowedTools", ["Bash"]],
    ["requestableTools", ["Bash"]],
    ["skillLevels", { deploy: "auto" }],
    ["capabilities", ["commands"]],
    ["systemPrompt", "autre"],
    ["profileId", "reviewer"],
  ])("refuse le champ %s (400), sans rien créer", async (field, value) => {
    const { body, duplicate, agents } = await setup();
    const before = (await agents()).length;
    const response = await duplicate({ ...body, [field]: value });
    expect(response.status).toBe(400);
    expect(await agents()).toHaveLength(before);
  });

  it("nom pris : 409 agent_name_taken", async () => {
    const { source, body, duplicate } = await setup();
    const response = await duplicate({ ...body, name: source.name });
    expect(response.status).toBe(409);
    expect((await json(response)).error).toEqual({
      code: "agent_name_taken",
      message: "Ce nom est déjà pris.",
    });
  });

  it("source disparue : 404 ; identifiant malformé : 404", async () => {
    const { body, duplicate } = await setup();
    const gone = await duplicate(body, UNKNOWN);
    expect(gone.status).toBe(404);
    expect((await json(gone)).error).toMatchObject({ message: "Cet agent n'existe plus." });
    expect((await duplicate(body, "pas-un-id")).status).toBe(404);
  });

  it("saisie invalide : 422 avec le champ", async () => {
    const { body, duplicate } = await setup();
    const response = await duplicate({ ...body, name: "  " });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "name" });
  });

  it("une copie ne se duplique pas : 409 agent_not_duplicable", async () => {
    const { body, duplicate } = await setup();
    const copy = (await json(await duplicate(body))).agent;
    const response = await duplicate({ ...body, name: "Bilal" }, copy.id);
    expect(response.status).toBe(409);
    expect((await json(response)).error).toMatchObject({ code: "agent_not_duplicable" });
  });
});
