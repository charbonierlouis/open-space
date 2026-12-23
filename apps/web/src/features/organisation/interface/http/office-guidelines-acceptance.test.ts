import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../../../testing/fake-clock";
import { FakeConnectorRegistry } from "../../../../testing/fake-connector-registry";
import { FakeCurrentUserProvider } from "../../../../testing/fake-current-user";
import { InMemoryRateLimiter } from "../../../../testing/in-memory-rate-limiter";
import { OFFICE_GUIDELINES_NOTICE } from "../../domain/agent-prompt";
import { BridgeTaskExecutionLink } from "../../infrastructure/bridge-task-execution-link";
import {
  DrizzleCompanyUnitOfWork,
  DrizzleOrganisationStore,
} from "../../infrastructure/db/drizzle-unit-of-work";
import { createPgliteDatabase } from "../../infrastructure/db/testing/test-database";
import { HttpOrganisationApi } from "../../infrastructure/http-organisation-api";
import { CryptoIdGenerator } from "../../infrastructure/system/crypto-id-generator";
import { createOrganisationHttpDeps } from "./deps";
import * as handlers from "./handlers";

/**
 * Consignes de bureau (#445), de bout en bout côté site : adaptateur HTTP du navigateur, vraies
 * routes, vraie base (PGlite, vraies migrations), puis le message `task.assign` posté au bridge.
 */

const HEAVY_PGLITE_TIMEOUT_MS = 30_000;
/** Plafond d'un message WebSocket accepté par le bridge (`MAX_MESSAGE_BYTES`). */
const BRIDGE_MAX_MESSAGE_BYTES = 1024 * 1024;

let database: Awaited<ReturnType<typeof createPgliteDatabase>>;

beforeAll(async () => {
  database = await createPgliteDatabase();
}, HEAVY_PGLITE_TIMEOUT_MS);

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  await database.reset();
});

type Params = Record<"officeId" | "guidelineId", string>;

/** Un « navigateur » neuf : adaptateurs neufs, tout vient de la base (équivaut à un rechargement). */
function openBrowser() {
  const clock = new FakeClock(1_000);
  const deps = createOrganisationHttpDeps(
    {
      store: new DrizzleOrganisationStore(database.db),
      companies: new DrizzleCompanyUnitOfWork(database.db),
      currentUser: new FakeCurrentUserProvider("fondateur"),
      ids: new CryptoIdGenerator(),
      clock,
      rateLimiter: new InMemoryRateLimiter(clock),
      registry: new FakeConnectorRegistry(),
    },
    { vercel: false },
    { mayClaimLegacy: false },
  );

  const request = (path: string, method: string, body?: BodyInit | null) =>
    new Request(`http://localhost:3000${path}`, {
      method,
      headers: {
        host: "localhost:3000",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body,
    });

  const routes: [string, RegExp, (request: Request, params: Params) => Promise<Response>][] = [
    ["GET", /^\/api\/offices$/, (r) => handlers.listOffices(r, deps)],
    [
      "POST",
      /^\/api\/offices\/([^/]+)\/guidelines$/,
      (r, p) => handlers.addOfficeGuideline(r, deps, p),
    ],
    [
      "PATCH",
      /^\/api\/offices\/([^/]+)\/guidelines\/([^/]+)$/,
      (r, p) => handlers.reviseOfficeGuideline(r, deps, p),
    ],
    [
      "DELETE",
      /^\/api\/offices\/([^/]+)\/guidelines\/([^/]+)$/,
      (r, p) => handlers.removeOfficeGuideline(r, deps, p),
    ],
    ["POST", /^\/api\/tasks\/dispatch$/, (r) => handlers.dispatchTasks(r, deps)],
  ];

  const api = new HttpOrganisationApi(async (url, init) => {
    const method = init?.method ?? "GET";
    for (const [verb, pattern, run] of routes) {
      const found = pattern.exec(url);
      if (verb === method && found) {
        const [, officeId = "", guidelineId = ""] = found;
        return run(request(url, method, init?.body), { officeId, guidelineId });
      }
    }
    throw new Error(`Route non prévue : ${method} ${url}`);
  });

  const post = async (path: string, body: unknown, run: typeof handlers.createOffice) => {
    const response = await run(request(path, "POST", JSON.stringify(body)), deps);
    expect(response.status).toBe(201);
    return response.json();
  };

  return {
    api,
    createOffice: async (name: string): Promise<string> =>
      (
        await post(
          "/api/offices",
          { name, workingDirectory: "tech", seats: 4 },
          handlers.createOffice,
        )
      ).office.id,
    recruit: async (body: Record<string, unknown>): Promise<{ id: string; name: string }> =>
      (await post("/api/agents", body, handlers.createAgent)).agent,
    duplicate: async (sourceId: string, body: Record<string, unknown>): Promise<{ id: string }> =>
      (
        await post(`/api/agents/${sourceId}/duplicate`, body, (r, d) =>
          handlers.duplicateAgent(r, d, { agentId: sourceId }),
        )
      ).agent,
    createTask: (officeId: string, agentId: string) =>
      post(
        "/api/tasks",
        { officeId, agentId, title: "Livrer", description: "Sans tests cette fois." },
        handlers.createTask,
      ),
    closeOffice: (officeId: string) =>
      handlers.deleteOffice(request(`/api/offices/${officeId}`, "DELETE"), deps, { officeId }),
  };
}

const custom = (officeId: string, systemPrompt: string) => ({
  name: "Ada",
  role: "Dev",
  systemPrompt,
  capabilities: ["read"],
  model: "",
  appearance: { color: "#112233" },
  officeId,
});

const value = <T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};

/** Réserve les tâches comme le navigateur, et rend les messages postés au bridge. */
async function launch(browser: ReturnType<typeof openBrowser>) {
  const posted: string[] = [];
  const link = new BridgeTaskExecutionLink({
    subscribe: () => () => {},
    post: (message) => {
      posted.push(JSON.stringify(message));
      return true;
    },
  });
  for (const assignment of value(await browser.api.claimTasks(5))) link.launch(assignment);
  return posted.map((raw) => ({
    raw,
    message: JSON.parse(raw) as { type: string; agent: { id: string; systemPrompt: string } },
  }));
}

const officeOf = async (browser: ReturnType<typeof openBrowser>, officeId: string) =>
  value(await browser.api.listOffices()).find((office) => office.id === officeId);

describe(
  "consignes de bureau (#445) : de l'écriture au message envoyé au bridge",
  { timeout: HEAVY_PGLITE_TIMEOUT_MS },
  () => {
    it("critère 2 : ajout, modification et suppression survivent à un rechargement", async () => {
      const first = openBrowser();
      const officeId = await first.createOffice("Tech");
      value(
        await first.api.addOfficeGuideline(officeId, "Développement en TDD et DDD obligatoire"),
      );
      value(await first.api.addOfficeGuideline(officeId, "Commits en français"));

      const reloaded = openBrowser();
      const added = (await officeOf(reloaded, officeId))?.guidelines ?? [];
      expect(added.map((guideline) => guideline.text)).toEqual([
        "Développement en TDD et DDD obligatoire",
        "Commits en français",
      ]);

      value(await reloaded.api.reviseOfficeGuideline(officeId, added[0]!.id, "TDD obligatoire"));
      value(await reloaded.api.removeOfficeGuideline(officeId, added[1]!.id));
      expect((await officeOf(openBrowser(), officeId))?.guidelines).toEqual([
        { id: added[0]!.id, text: "TDD obligatoire" },
      ]);
    });

    it.each([
      ["agent personnalisé", (officeId: string) => custom(officeId, "")],
      ["profil du catalogue", (officeId: string) => ({ profileId: "reviewer", officeId })],
    ])(
      "critère 20 : recrutement (%s) dans un bureau à consignes, puis tâche lancée",
      async (_, hire) => {
        const browser = openBrowser();
        const officeId = await browser.createOffice("Tech");
        value(await browser.api.addOfficeGuideline(officeId, "TDD obligatoire"));
        const agent = await browser.recruit(hire(officeId));
        await browser.createTask(officeId, agent.id);

        const [sent, ...others] = await launch(browser);
        expect(others).toEqual([]);
        expect(sent?.message).toMatchObject({ type: "task.assign", agent: { id: agent.id } });
        expect(sent?.message.agent.systemPrompt).toContain(
          `${OFFICE_GUIDELINES_NOTICE}\n1. TDD obligatoire\n--- Fin des consignes du bureau ---`,
        );
      },
    );

    it("critère 20 : agent dupliqué (#444) vers un autre bureau, puis tâche lancée", async () => {
      const browser = openBrowser();
      const [from, to] = [await browser.createOffice("Tech"), await browser.createOffice("Design")];
      value(await browser.api.addOfficeGuideline(from, "TDD obligatoire"));
      value(await browser.api.addOfficeGuideline(to, "Maquette avant code"));
      const source = await browser.recruit({ profileId: "reviewer", officeId: from });
      const copy = await browser.duplicate(source.id, {
        officeId: to,
        name: "Zélie",
        color: "#3b82f6",
      });
      await browser.createTask(to, copy.id);

      const [sent] = await launch(browser);
      expect(sent?.message.agent.id).toBe(copy.id);
      expect(sent?.message.agent.systemPrompt).toContain("\n1. Maquette avant code\n");
      expect(sent?.message.agent.systemPrompt).not.toContain("TDD obligatoire");
    });

    it("critère 21 : 20 000 caractères propres et 20 consignes de 500 partent entiers", async () => {
      const browser = openBrowser();
      const officeId = await browser.createOffice("Tech");
      // Caractères de 2 octets : le plus lourd reste loin du plafond du bridge.
      const rules = Array.from({ length: 20 }, (_, i) => `${i}`.padStart(3, "0").padEnd(500, "é"));
      for (const rule of rules) value(await browser.api.addOfficeGuideline(officeId, rule));
      const own = `${"à".repeat(19_997)}FIN`;
      const agent = await browser.recruit(custom(officeId, own));
      await browser.createTask(officeId, agent.id);

      const [sent] = await launch(browser);
      const block = [
        "--- Consignes du bureau ---",
        OFFICE_GUIDELINES_NOTICE,
        ...rules.map((rule, index) => `${index + 1}. ${rule}`),
        "--- Fin des consignes du bureau ---",
      ].join("\n");
      expect(sent?.message.agent.systemPrompt).toBe(`${block}\n\n${own}`);
      expect(new TextEncoder().encode(sent?.raw).length).toBeLessThan(BRIDGE_MAX_MESSAGE_BYTES);
    });

    it("critère 22 : fermer le bureau supprime ses consignes avec lui", async () => {
      const browser = openBrowser();
      const officeId = await browser.createOffice("Tech");
      value(await browser.api.addOfficeGuideline(officeId, "Secret du bureau fermé"));

      expect((await browser.closeOffice(officeId)).status).toBeLessThan(300);

      expect(await officeOf(openBrowser(), officeId)).toBeUndefined();
      const stored = await database.db.$client.query(
        "SELECT id FROM offices WHERE guidelines::text LIKE '%Secret du bureau%'",
      );
      expect(stored.rows).toEqual([]);
      expect(await browser.api.addOfficeGuideline(officeId, "Revenante")).toMatchObject({
        ok: false,
        error: { code: "not_found" },
      });
    });
  },
);
