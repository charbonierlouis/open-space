import { READ_ONLY_TOOLS, type Id } from "@open-space/shared/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../../../testing/fake-clock";
import { FakeCurrentUserProvider } from "../../../../testing/fake-current-user";
import { InMemoryRateLimiter } from "../../../../testing/in-memory-rate-limiter";
import { HireAgent } from "../../application/hire-agent";
import { OpenOffice } from "../../application/open-office";
import { SeedOrganisation } from "../../application/seed-organisation";
import type { TaskAssignment } from "../../domain/dispatch";
import { RECRUITMENT_CATALOGUE, hireDraftOf } from "../../domain/recruitment-catalogue";
import { toolPolicyFor } from "../../domain/tool-policy";
import {
  DrizzleCompanyUnitOfWork,
  DrizzleOrganisationStore,
  DrizzleOrganisationUnitOfWork,
} from "../../infrastructure/db/drizzle-unit-of-work";
import { createPgliteDatabase } from "../../infrastructure/db/testing/test-database";
import { BridgeTaskExecutionLink } from "../../infrastructure/bridge-task-execution-link";
import { CryptoIdGenerator } from "../../infrastructure/system/crypto-id-generator";
import { FakeConnectorRegistry } from "@/testing/fake-connector-registry";
import { createOrganisationHttpDeps } from "./deps";
import * as handlers from "./handlers";

// Acceptation de #187 : vraie route HTTP + vraie base (PGlite, vraies migrations), puis le lien
// site -> bridge (`task.assign`). Aucun import du bridge : on vérifie le message émis.

/** Client SQL brut de la base de test (PGlite). */
const sql = () =>
  database.db.$client as { query<T = unknown>(text: string): Promise<{ rows: T[] }> };

const HEAVY_TIMEOUT_MS = 60_000;
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;
let deps: ReturnType<typeof createOrganisationHttpDeps>;
let companyId: Id;
const clock = new FakeClock(1_000);

beforeAll(async () => {
  database = await createPgliteDatabase();
}, HEAVY_TIMEOUT_MS);
afterAll(() => database.close());

beforeEach(async () => {
  await database.reset();
  deps = createOrganisationHttpDeps(
    {
      store: new DrizzleOrganisationStore(database.db),
      companies: new DrizzleCompanyUnitOfWork(database.db),
      currentUser: new FakeCurrentUserProvider("user-187"),
      ids: new CryptoIdGenerator(),
      clock,
      rateLimiter: new InMemoryRateLimiter(clock),
      registry: new FakeConnectorRegistry(),
    },
    { vercel: false },
    { mayClaimLegacy: true },
  );
  const company = await json(await call(handlers.getCompany, "GET", "/api/company"));
  companyId = company.company.id;
}, HEAVY_TIMEOUT_MS);

async function json(response: Response): Promise<Json> {
  return (await response.json()) as Json;
}
function call(
  handler: (...args: any[]) => Promise<Response>, // eslint-disable-line @typescript-eslint/no-explicit-any
  method: string,
  path: string,
  body?: unknown,
  params?: Record<string, string>,
) {
  const request = new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return params ? handler(request, deps, params) : handler(request, deps);
}

const hireBody = (extra: Record<string, unknown> = {}) => ({
  name: "Ada",
  role: "Dev",
  systemPrompt: "",
  model: "",
  appearance: { color: "#112233" },
  officeId: null,
  ...extra,
});
const hire = async (capabilities: unknown, extra: Record<string, unknown> = {}) =>
  call(handlers.createAgent, "POST", "/api/agents", hireBody({ capabilities, ...extra }));
const patch = (agentId: string, body: unknown) =>
  call(handlers.updateAgent, "PATCH", `/api/agents/${agentId}`, body, { agentId });
const read = async (agentId: string) =>
  (
    await json(
      await call(handlers.getAgent, "GET", `/api/agents/${agentId}`, undefined, { agentId }),
    )
  ).agent;
const policyOf = (agent: Json) => ({
  allowedTools: agent.allowedTools,
  requestableTools: agent.requestableTools,
  toolApproval: agent.toolApproval,
});

/** Insère un agent d'avant #69 : `requestable_tools` à NULL (l'API ne sait plus en créer). */
async function insertLegacyAgent(id: string, approval = "ask_always"): Promise<void> {
  await sql().query(
    `INSERT INTO agents (company_id, id, name, role, system_prompt, allowed_tools, tool_approval, model, appearance, office_id, created_at, updated_at)
     VALUES ('${companyId}', '${id}', 'Vieux', 'Dev', '', '{Read,Edit,Bash}', '${approval}', '', '{"color":"#112233"}', NULL, now(), now())`,
  );
}
async function requestableColumn(id: string): Promise<unknown> {
  const { rows } = await sql().query<{ requestable_tools: unknown }>(
    `SELECT requestable_tools FROM agents WHERE id = '${id}'`,
  );
  return rows[0]?.requestable_tools;
}

/** Met une tâche dans un bureau pour l'agent, la fait réserver par la vraie route, rend le `task.assign`. */
async function taskAssignFor(agent: Json): Promise<Json> {
  const office = await json(
    await call(handlers.createOffice, "POST", "/api/offices", {
      name: "Bureau",
      workingDirectory: "open-space",
      seats: 4,
    }),
  );
  const moved = await patch(agent.id, { officeId: office.office.id });
  expect(moved.status).toBe(200);
  const task = await call(handlers.createTask, "POST", "/api/tasks", {
    officeId: office.office.id,
    title: "Tâche",
    description: "Détails",
    agentId: agent.id,
  });
  expect(task.status).toBe(201);
  const dispatched = await json(
    await call(handlers.dispatchTasks, "POST", "/api/tasks/dispatch", { capacity: 4 }),
  );
  expect(dispatched.assignments).toHaveLength(1);
  const assignment = { ...dispatched.assignments[0], tools: [] } as unknown as TaskAssignment;
  const posted: Json[] = [];
  const link = new BridgeTaskExecutionLink(
    { subscribe: () => () => undefined, post: (m: unknown) => (posted.push(m as Json), true) },
    () => 99,
  );
  expect(link.launch(assignment)).toBe(true);
  return posted[0] as Json;
}

describe("#187 : aucun outil de plus pour un agent restreint (route + PGlite + task.assign)", () => {
  it("les refus laissent l'agent intact et la politique envoyée au bridge identique", async () => {
    const created = await hire(["read"]);
    expect(created.status).toBe(201);
    const agent = (await json(created)).agent;
    const expected = toolPolicyFor(["read"]);
    expect(policyOf(agent)).toEqual(expected);
    const before = await read(agent.id);

    for (const body of [
      { allowedTools: ["Bash"] },
      { requestableTools: ["Edit", "Bash"] },
      { requestableTools: [] },
      { name: "X", allowedTools: ["Read", "Bash"], requestableTools: ["Bash"] },
    ]) {
      expect((await patch(agent.id, body)).status).toBe(400);
    }
    const loosen = await patch(agent.id, { toolApproval: "ask_always" });
    expect(loosen.status).toBe(422);
    expect((await json(loosen)).error).toMatchObject({ field: "toolApproval" });

    expect(await read(agent.id)).toEqual(before);
    expect(await requestableColumn(agent.id)).toEqual([]);

    const assign = await taskAssignFor(before);
    expect(assign.type).toBe("task.assign");
    expect(assign.agent).toMatchObject(expected);
    expect(assign.agent.allowedTools).toEqual([...READ_ONLY_TOOLS]);
    expect(assign.agent.requestableTools).toEqual([]);
  });

  it("un agent qui peut demander Edit/Bash garde exactement cette liste après les refus", async () => {
    const agent = (await json(await hire(["read", "edit", "commands"]))).agent;
    expect(agent.requestableTools).not.toBeNull();
    for (const body of [
      { requestableTools: ["Bash", "Write"] },
      { toolApproval: "auto_read_only" },
    ]) {
      expect((await patch(agent.id, body)).status).toBeGreaterThanOrEqual(400);
    }
    // Un PATCH valide ne touche pas non plus aux outils.
    expect((await patch(agent.id, { name: "Renommé", toolApproval: "ask_always" })).status).toBe(
      200,
    );
    expect(await requestableColumn(agent.id)).toEqual(agent.requestableTools);
    const assign = await taskAssignFor(await read(agent.id));
    expect(assign.agent).toMatchObject(toolPolicyFor(["read", "edit", "commands"]));
  });
});

describe("#187 : un agent créé par l'API est toujours restreint", () => {
  it("400 sans capacités, 422 avec [], 400 avec des listes brutes, 201 avec des capacités", async () => {
    expect((await hire(undefined)).status).toBe(400);
    const empty = await hire([]);
    expect(empty.status).toBe(422);
    for (const extra of [
      { allowedTools: ["Bash"] },
      { requestableTools: ["Bash"] },
      { toolApproval: "auto_read_only" },
    ]) {
      expect((await hire(["read"], extra)).status).toBe(400);
    }
    const listed = (await json(await call(handlers.listAgents, "GET", "/api/agents"))).agents;
    expect(listed.filter((agent: Json) => agent.kind !== "ceo")).toEqual([]);

    const ok = await json(await hire(["read", "edit"]));
    expect(ok.agent.requestableTools).toEqual(toolPolicyFor(["read", "edit"]).requestableTools);
    expect(await requestableColumn(ok.agent.id)).not.toBeNull();
  });
});

describe("#187 : pas de régression", () => {
  it(
    "chaque profil du catalogue, embauché par ses capacités, a la politique de son brouillon",
    async () => {
      for (const profile of RECRUITMENT_CATALOGUE) {
        const hired = await json(
          await call(handlers.createAgent, "POST", "/api/agents", {
            ...hireDraftOf(profile),
            officeId: null,
          }),
        );
        expect(hired.agent, profile.id).toBeDefined();
        expect(policyOf(hired.agent), profile.id).toEqual({
          allowedTools: [...profile.draft.allowedTools],
          requestableTools: [...(profile.draft.requestableTools ?? [])],
          toolApproval: profile.draft.toolApproval,
        });
      }
    },
    HEAVY_TIMEOUT_MS,
  );

  it("un profil personnalisé s'embauche avec la politique de ses capacités", async () => {
    const created = await call(handlers.createCustomProfile, "POST", "/api/catalogue", {
      name: "Sur mesure",
      jobTitle: "Testeur",
      instructions: "Teste.",
      capabilities: ["read", "web"],
      model: "sonnet",
      color: "#3b82f6",
    });
    expect(created.status).toBe(201);
    const { profile } = await json(created);
    const catalogue = await json(await call(handlers.listCatalogue, "GET", "/api/catalogue"));
    const listed = catalogue.profiles.find((p: Json) => p.id === profile.id);
    expect(listed).toBeDefined();
    const hired = await json(
      await call(handlers.createAgent, "POST", "/api/agents", {
        name: listed.draft.name,
        role: listed.draft.role,
        systemPrompt: listed.draft.systemPrompt,
        model: listed.draft.model,
        appearance: listed.draft.appearance,
        capabilities: listed.capabilities.map((c: Json) => c.id ?? c),
        officeId: null,
      }),
    );
    expect(policyOf(hired.agent)).toEqual(toolPolicyFor(["read", "web"]));
  });

  it("équipe de départ : politique d'avant, sauf Grace en auto_read_only", async () => {
    const uow = new DrizzleOrganisationUnitOfWork(database.db, companyId);
    const ids = new CryptoIdGenerator();
    const seed = new SeedOrganisation(
      uow,
      new OpenOffice(uow, ids, clock),
      new HireAgent(uow, ids, clock),
    );
    expect(await seed.execute()).toEqual({ ok: true, value: { seeded: true } });
    const { agents } = await json(await call(handlers.listAgents, "GET", "/api/agents"));
    const team = agents.filter((a: Json) => a.kind !== "ceo");
    expect(team.map((a: Json) => a.name).sort()).toEqual(["Ada", "Grace", "Linus"]);
    for (const agent of team) {
      expect(policyOf(agent), agent.name).toEqual({
        allowedTools: [...READ_ONLY_TOOLS],
        requestableTools: [],
        toolApproval: "auto_read_only",
      });
    }
  });

  it("un agent d'avant #69 (NULL en SQL) change toolApproval, puis est restreint (#185) et se verrouille", async () => {
    const id = "00000000-0000-4000-8000-0000000000a9";
    await insertLegacyAgent(id);
    expect(await requestableColumn(id)).toBeNull();
    const changed = await patch(id, { toolApproval: "auto_read_only" });
    expect(changed.status).toBe(200);
    expect((await json(changed)).agent.toolApproval).toBe("auto_read_only");
    expect(await requestableColumn(id)).toBeNull(); // le PATCH ne touche pas aux outils
    expect((await patch(id, { allowedTools: ["Bash"] })).status).toBe(400);

    const restricted = await call(
      handlers.restrictAgent,
      "POST",
      `/api/agents/${id}/restriction`,
      { capabilities: ["read"] },
      { agentId: id },
    );
    expect(restricted.status).toBe(200);
    expect(policyOf(await read(id))).toEqual(toolPolicyFor(["read"]));
    expect((await patch(id, { toolApproval: "ask_always" })).status).toBe(422);
  });
});
