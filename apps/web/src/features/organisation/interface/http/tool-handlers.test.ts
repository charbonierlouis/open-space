import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { FakeClock } from "@/testing/fake-clock";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";
import { RATE_LIMITS } from "./rate-limit-policy";
import { createHttpWorld } from "./testing/http-world";

// Outils de l'entreprise et accès en cascade (#116) : routes `/api/company/tools`,
// `/api/offices/:id/tools`, `/api/agents/:id/tools` et `/api/agents/:id/tools/effective`.

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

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

const docs = { kind: "plugin", name: "Documentation", path: "plugins/docs" };
const github = { kind: "plugin", name: "GitHub", path: "plugins/github" };
const browser = { kind: "browser", name: "Navigateur" };

function setup() {
  const world = createHttpWorld({ ids: new UuidSequence() });
  const { deps } = world;
  // Entreprise de l'utilisateur enregistrée d'avance : `seedCeo` et les requêtes la partagent.
  world.companyIdOf("user-test");
  const addTool = (body: unknown) =>
    handlers.addCompanyTool(call("/api/company/tools", "POST", body), deps);
  const listTools = async () =>
    (await json(await handlers.listCompanyTools(call("/api/company/tools"), deps))).tools;
  const createOffice = async (name = "Siège", slot?: { x: number; y: number }) =>
    (
      await json(
        await handlers.createOffice(
          call("/api/offices", "POST", {
            name,
            workingDirectory: name.toLowerCase(),
            seats: 3,
            ...(slot ? { slot } : {}),
          }),
          deps,
        ),
      )
    ).office.id as Id;
  const hire = async (officeId: Id | null, name = "Ada") =>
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
  const setOffice = (officeId: Id, body: unknown) =>
    handlers.setOfficeToolAccess(call(`/api/offices/${officeId}/tools`, "PUT", body), deps, {
      officeId,
    });
  const setAgent = (agentId: Id, body: unknown) =>
    handlers.setAgentToolAccess(call(`/api/agents/${agentId}/tools`, "PUT", body), deps, {
      agentId,
    });
  const effective = async (agentId: Id) =>
    (
      await json(
        await handlers.getEffectiveTools(call(`/api/agents/${agentId}/tools/effective`), deps, {
          agentId,
        }),
      )
    ).tools.map((tool: { id: string }) => tool.id);
  const removeTool = (toolId: string) =>
    handlers.removeCompanyTool(call(`/api/company/tools/${toolId}`, "DELETE"), deps, { toolId });
  return {
    world,
    deps,
    addTool,
    listTools,
    createOffice,
    hire,
    setOffice,
    setAgent,
    effective,
    removeTool,
  };
}

describe("GET et POST /api/company/tools", () => {
  it("liste vide au départ, puis les outils ajoutés par identifiant", async () => {
    const s = setup();
    expect(await s.listTools()).toEqual([]);
    await s.addTool(github);
    await s.addTool(docs);
    expect((await s.listTools()).map((tool: { id: string }) => tool.id)).toEqual([
      "documentation",
      "github",
    ]);
  });

  it("201 : l'outil créé, son identifiant dérivé du nom, et Location", async () => {
    const s = setup();
    const response = await s.addTool(docs);
    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe("/api/company/tools/documentation");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await json(response)).toEqual({
      tool: { id: "documentation", ...docs },
    });
  });

  it("n'expose que les champs de chaque type (pas de null, pas de champ vide)", async () => {
    const s = setup();
    await s.addTool(github);
    await s.addTool(browser);
    const tools = await s.listTools();
    expect(tools).toEqual([
      { id: "browser", kind: "browser", name: "Navigateur" },
      { id: "github", ...github },
    ]);
  });

  it("422 : un connecteur ne se crée plus ici (#290, ils viennent de Claude Code)", async () => {
    const s = setup();
    const response = await s.addTool({
      kind: "connector",
      name: "Docs",
      transport: "http",
      url: "https://docs.example.com/mcp",
    });
    expect([400, 422]).toContain(response.status);
    expect(await s.listTools()).toEqual([]);
  });

  it.each([
    { url: "https://docs.example.com/mcp" },
    { transport: "http" },
    { command: "server --token=abc" },
  ])("400 : un outil n'a plus ni adresse, ni transport, ni commande (#290) : %j", async (extra) => {
    const s = setup();
    expect((await s.addTool({ ...docs, ...extra })).status).toBe(400);
    expect(await s.listTools()).toEqual([]);
  });

  it("409 tool_exists pour un identifiant déjà pris", async () => {
    const s = setup();
    await s.addTool(docs);
    const response = await s.addTool(docs);
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("tool_exists");
  });

  it.each([
    [{ ...docs, name: "" }, "name"],
    [{ ...docs, id: "Pas Un Slug" }, "id"],
  ])("422 avec le champ fautif : %j", async (body, field) => {
    const s = setup();
    const response = await s.addTool(body);
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field });
    expect(await s.listTools()).toEqual([]);
  });

  it.each([
    ["token", "ghp_x"],
    ["apiKey", "k"],
    ["secret", "s"],
    ["password", "p"],
    ["headers", { Authorization: "Bearer x" }],
    ["env", { GITHUB_TOKEN: "x" }],
    ["unknown", 1],
  ])("400 : le champ « %s » n'existe pas (schéma strict), rien n'est écrit", async (key, value) => {
    const s = setup();
    const response = await s.addTool({ ...github, [key]: value });
    expect(response.status).toBe(400);
    const text = JSON.stringify(await json(response));
    expect(text).not.toContain(key === "unknown" ? "ghp_x" : String(JSON.stringify(value)));
    expect(await s.listTools()).toEqual([]);
  });

  it("400 si le corps n'est pas un objet valide (type ou transport inconnu, corps vide)", async () => {
    const s = setup();
    expect((await s.addTool({ ...docs, transport: "ws" })).status).toBe(400);
    expect((await s.addTool({ ...docs, kind: "skill" })).status).toBe(400);
    expect((await s.addTool({})).status).toBe(400);
    expect((await s.addTool({ ...docs, kind: 3 })).status).toBe(400);
  });

  it("la création est limitée comme les autres créations (classe « creation »)", async () => {
    const world = createHttpWorld({ clock: new FakeClock(125_000) });
    for (let i = 0; i < RATE_LIMITS.creation.limit; i += 1) {
      const response = await handlers.addCompanyTool(
        call("/api/company/tools", "POST", {}),
        world.deps,
      );
      expect(response.status).toBe(400);
    }
    const limited = await handlers.addCompanyTool(
      call("/api/company/tools", "POST", {}),
      world.deps,
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).not.toBeNull();
  });
});

describe("DELETE /api/company/tools/:toolId", () => {
  it("204 et l'outil disparaît", async () => {
    const s = setup();
    await s.addTool(docs);
    const response = await s.removeTool("documentation");
    expect(response.status).toBe(204);
    expect(await s.listTools()).toEqual([]);
  });

  it("404 pour un outil inconnu ou un identifiant qui n'est pas un slug", async () => {
    const s = setup();
    expect((await s.removeTool("inconnu")).status).toBe(404);
    expect((await s.removeTool("Pas%20Un%20Slug")).status).toBe(404);
    expect((await s.removeTool("..")).status).toBe(404);
  });
});

describe("PUT /api/offices/:officeId/tools", () => {
  it("définit l'accès du bureau, exposé dans le DTO du bureau", async () => {
    const s = setup();
    await s.addTool(docs);
    await s.addTool(github);
    const office = await s.createOffice();
    const response = await s.setOffice(office, { mode: "explicit", toolIds: ["github"] });
    expect(response.status).toBe(200);
    expect((await json(response)).office).toMatchObject({
      id: office,
      toolAccess: { mode: "explicit", toolIds: ["github"] },
    });
    const read = await handlers.getOffice(call(`/api/offices/${office}`), s.deps, {
      officeId: office,
    });
    expect((await json(read)).office.toolAccess).toEqual({
      mode: "explicit",
      toolIds: ["github"],
    });
  });

  it("un bureau neuf est en inherit", async () => {
    const s = setup();
    const office = await s.createOffice();
    const read = await handlers.getOffice(call(`/api/offices/${office}`), s.deps, {
      officeId: office,
    });
    expect((await json(read)).office.toolAccess).toEqual({ mode: "inherit" });
  });

  it("422 si la sélection sort des outils de l'entreprise", async () => {
    const s = setup();
    await s.addTool(docs);
    const office = await s.createOffice();
    const response = await s.setOffice(office, {
      mode: "explicit",
      toolIds: ["documentation", "x"],
    });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "toolIds" });
  });

  it.each([
    [{}],
    [{ mode: "all" }],
    [{ mode: "explicit" }],
    [{ mode: "explicit", toolIds: "docs" }],
    [{ mode: "inherit", toolIds: [] }],
    [{ mode: "inherit", extra: 1 }],
    [{ mode: "explicit", toolIds: [], extra: 1 }],
  ])("400 ou 422 pour un corps invalide : %j", async (body) => {
    const s = setup();
    const office = await s.createOffice();
    const response = await s.setOffice(office, body);
    expect([400, 422]).toContain(response.status);
  });

  it("404 pour un identifiant de bureau qui n'est pas un UUID ou inconnu ; 409 pour le CEO", async () => {
    const s = setup();
    expect(
      (
        await handlers.setOfficeToolAccess(
          call("/api/offices/x/tools", "PUT", { mode: "inherit" }),
          s.deps,
          {
            officeId: "x",
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (await s.setOffice("20000000-0000-4000-8000-000000000000", { mode: "inherit" })).status,
    ).toBe(404);
    const { office } = await s.world.seedCeo();
    const ceo = await s.setOffice(office.id, { mode: "inherit" });
    expect(ceo.status).toBe(409);
    expect((await json(ceo)).error.code).toBe("ceo_office_locked");
  });
});

describe("PUT /api/agents/:agentId/tools", () => {
  it("définit l'accès de l'agent, exposé dans son DTO", async () => {
    const s = setup();
    await s.addTool(docs);
    const agent = await s.hire(await s.createOffice());
    const response = await s.setAgent(agent, { mode: "explicit", toolIds: ["documentation"] });
    expect(response.status).toBe(200);
    expect((await json(response)).agent).toMatchObject({
      id: agent,
      toolAccess: { mode: "explicit", toolIds: ["documentation"] },
    });
  });

  it("un agent neuf est en inherit (liste des agents comprise)", async () => {
    const s = setup();
    await s.hire(null);
    const list = await json(await handlers.listAgents(call("/api/agents"), s.deps));
    expect(list.agents[0].toolAccess).toEqual({ mode: "inherit" });
  });

  it("422 si la sélection n'est pas incluse dans celle du bureau", async () => {
    const s = setup();
    await s.addTool(docs);
    await s.addTool(github);
    const office = await s.createOffice();
    await s.setOffice(office, { mode: "explicit", toolIds: ["github"] });
    const agent = await s.hire(office);
    const response = await s.setAgent(agent, { mode: "explicit", toolIds: ["documentation"] });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "toolIds" });
  });

  it("404 : agent inconnu ou identifiant invalide ; 409 pour le CEO", async () => {
    const s = setup();
    expect(
      (await s.setAgent("20000000-0000-4000-8000-000000000000", { mode: "inherit" })).status,
    ).toBe(404);
    expect((await s.setAgent("x", { mode: "inherit" })).status).toBe(404);
    const { agent } = await s.world.seedCeo();
    const ceo = await s.setAgent(agent.id, { mode: "inherit" });
    expect(ceo.status).toBe(409);
    expect((await json(ceo)).error.code).toBe("ceo_locked");
  });
});

describe("GET /api/agents/:agentId/tools/effective", () => {
  it("entreprise ∩ bureau ∩ agent", async () => {
    const s = setup();
    await s.addTool(docs);
    await s.addTool(github);
    await s.addTool(browser);
    const office = await s.createOffice();
    await s.setOffice(office, { mode: "explicit", toolIds: ["documentation", "github"] });
    const agent = await s.hire(office);
    expect(await s.effective(agent)).toEqual(["documentation", "github"]);
    await s.setAgent(agent, { mode: "explicit", toolIds: ["github"] });
    expect(await s.effective(agent)).toEqual(["github"]);
  });

  it("renvoie des outils complets, sans secret", async () => {
    const s = setup();
    await s.addTool(github);
    const agent = await s.hire(await s.createOffice());
    const response = await handlers.getEffectiveTools(
      call(`/api/agents/${agent}/tools/effective`),
      s.deps,
      { agentId: agent },
    );
    expect(await json(response)).toEqual({ tools: [{ id: "github", ...github }] });
  });

  it("un outil ajouté après coup arrive chez un agent en inherit, pas dans un bureau explicite", async () => {
    const s = setup();
    await s.addTool(docs);
    const open = await s.createOffice("Ouvert");
    const closed = await s.createOffice("Fermé", { x: 1, y: 0 });
    await s.setOffice(closed, { mode: "explicit", toolIds: ["documentation"] });
    const inOpen = await s.hire(open);
    const inClosed = await s.hire(closed, "Bob");
    await s.addTool(github);
    expect(await s.effective(inOpen)).toEqual(["documentation", "github"]);
    expect(await s.effective(inClosed)).toEqual(["documentation"]);
  });

  it("le CEO n'a aucun outil ; agent inconnu : 404", async () => {
    const s = setup();
    await s.addTool(docs);
    const { agent } = await s.world.seedCeo();
    expect(await s.effective(agent.id)).toEqual([]);
    const unknown = await handlers.getEffectiveTools(
      call("/api/agents/x/tools/effective"),
      s.deps,
      { agentId: "20000000-0000-4000-8000-000000000000" },
    );
    expect(unknown.status).toBe(404);
  });
});

describe("retrait en cascade, de bout en bout", () => {
  it("retirer un outil de l'entreprise le retire du bureau et de l'agent", async () => {
    const s = setup();
    await s.addTool(docs);
    await s.addTool(github);
    const office = await s.createOffice();
    await s.setOffice(office, { mode: "explicit", toolIds: ["documentation", "github"] });
    const agent = await s.hire(office);
    await s.setAgent(agent, { mode: "explicit", toolIds: ["github"] });
    expect((await s.removeTool("github")).status).toBe(204);
    const officeRead = await handlers.getOffice(call(`/api/offices/${office}`), s.deps, {
      officeId: office,
    });
    expect((await json(officeRead)).office.toolAccess).toEqual({
      mode: "explicit",
      toolIds: ["documentation"],
    });
    const agentRead = await handlers.getAgent(call(`/api/agents/${agent}`), s.deps, {
      agentId: agent,
    });
    expect((await json(agentRead)).agent.toolAccess).toEqual({ mode: "explicit", toolIds: [] });
    expect(await s.effective(agent)).toEqual([]);
  });
});
