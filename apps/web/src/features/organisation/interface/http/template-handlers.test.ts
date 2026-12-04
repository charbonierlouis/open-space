import { describe, expect, it } from "vitest";
import { createHttpWorld } from "./testing/http-world";
import * as handlers from "./handlers";

const call = (method: string, path: string, body?: unknown) =>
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

describe("GET /api/company-templates", () => {
  it("liste les modèles avec leurs bureaux et leurs agents résolus du catalogue", async () => {
    const world = createHttpWorld();
    const response = await handlers.listCompanyTemplates(
      call("GET", "/api/company-templates"),
      world.deps,
    );
    expect(response.status).toBe(200);
    const { templates } = await json(response);
    const content = templates.find((t: { id: string }) => t.id === "content");
    expect(content).toMatchObject({ name: expect.any(String), icon: expect.any(String) });
    expect(content.offices).toHaveLength(2);
    const agent = content.offices[0].agents[0];
    expect(Object.keys(agent).sort()).toEqual(["color", "name", "profileId", "role"]);
    expect(content.offices[0]).toMatchObject({
      key: expect.any(String),
      ambiance: expect.any(String),
    });
  });

  it("sans session : 401", async () => {
    const world = createHttpWorld();
    world.currentUser.signOut();
    const response = await handlers.listCompanyTemplates(
      call("GET", "/api/company-templates"),
      world.deps,
    );
    expect(response.status).toBe(401);
  });
});

describe("POST /api/company/template", () => {
  const apply = (world: ReturnType<typeof createHttpWorld>, body: unknown) =>
    handlers.applyCompanyTemplate(call("POST", "/api/company/template", body), world.deps);

  it("201 avec le nombre de bureaux et d'agents", async () => {
    const world = createHttpWorld();
    const { templates } = await json(
      await handlers.listCompanyTemplates(call("GET", "/api/company-templates"), world.deps),
    );
    const content = templates.find((t: { id: string }) => t.id === "content");
    const projects = Object.fromEntries(content.offices.map((o: { key: string }) => [o.key, "p"]));
    const response = await apply(world, { templateId: "content", projects });
    expect(response.status).toBe(201);
    expect(await json(response)).toEqual({ offices: 2, agents: 4 });
  });

  it("409 si l'entreprise a déjà un bureau", async () => {
    const world = createHttpWorld();
    await handlers.createOffice(
      call("POST", "/api/offices", { name: "Siège", workingDirectory: "s", seats: 3 }),
      world.deps,
    );
    const response = await apply(world, {
      templateId: "content",
      projects: { writing: "a", social: "b" },
    });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("company_not_empty");
  });

  it("201 sans aucun projet : les bureaux sont créés sans projet (#138)", async () => {
    const world = createHttpWorld();
    const response = await apply(world, { templateId: "content", projects: {} });
    expect(response.status).toBe(201);
    expect(await json(response)).toEqual({ offices: 2, agents: 4 });
    const { offices } = await json(
      await handlers.listOffices(call("GET", "/api/offices"), world.deps),
    );
    const standard = offices.filter((office: { kind: string }) => office.kind === "standard");
    expect(standard.map((office: { workingDirectory: string }) => office.workingDirectory)).toEqual(
      ["", ""],
    );
  });

  it("422 si un projet fourni est invalide", async () => {
    const world = createHttpWorld();
    const response = await apply(world, { templateId: "content", projects: { writing: "../x" } });
    expect(response.status).toBe(422);
  });

  it("400 sur clé inconnue ou projets mal formés", async () => {
    const world = createHttpWorld();
    expect((await apply(world, { templateId: "content", projects: {}, x: 1 })).status).toBe(400);
    expect((await apply(world, { templateId: "content", projects: { a: 1 } })).status).toBe(400);
    expect((await apply(world, { projects: {} })).status).toBe(400);
  });
});

describe("POST /api/company/template : outils choisis (#116)", () => {
  const docs = {
    kind: "connector",
    name: "Documentation",
    transport: "http",
    url: "https://docs.example.com/mcp",
  };
  const apply = (world: ReturnType<typeof createHttpWorld>, body: unknown) =>
    handlers.applyCompanyTemplate(call("POST", "/api/company/template", body), world.deps);
  const tools = async (world: ReturnType<typeof createHttpWorld>) =>
    (await json(await handlers.listCompanyTools(call("GET", "/api/company/tools"), world.deps)))
      .tools;
  const projects = { web: "boutique", api: "boutique-api" };

  it("201 : les outils sont ajoutés à l'entreprise avec les bureaux et les agents", async () => {
    const world = createHttpWorld();
    const response = await apply(world, {
      templateId: "fullstack",
      projects,
      tools: [docs, { kind: "browser", name: "Navigateur" }],
    });
    expect(response.status).toBe(201);
    expect(await json(response)).toEqual({ offices: 2, agents: 4 });
    expect((await tools(world)).map((tool: { id: string }) => tool.id)).toEqual([
      "browser",
      "documentation",
    ]);
  });

  it("la liste est facultative", async () => {
    const world = createHttpWorld();
    expect((await apply(world, { templateId: "fullstack", projects })).status).toBe(201);
    expect(await tools(world)).toEqual([]);
  });

  it("422 et rien d'écrit si un outil est invalide (secret dans l'URL)", async () => {
    const world = createHttpWorld();
    const response = await apply(world, {
      templateId: "fullstack",
      projects,
      tools: [{ ...docs, url: "https://u:p@docs.example.com" }],
    });
    expect(response.status).toBe(422);
    expect((await json(response)).error).toMatchObject({ code: "invalid", field: "url" });
    expect(await tools(world)).toEqual([]);
    const offices = await json(await handlers.listOffices(call("GET", "/api/offices"), world.deps));
    // Seul le bureau du CEO, fondé avec l'entreprise : aucun bureau du modèle.
    expect(offices.offices.map((office: { kind: string }) => office.kind)).toEqual(["ceo"]);
  });

  it("409 pour deux outils de même identifiant", async () => {
    const world = createHttpWorld();
    const response = await apply(world, {
      templateId: "fullstack",
      projects,
      tools: [docs, docs],
    });
    expect(response.status).toBe(409);
    expect((await json(response)).error.code).toBe("tool_exists");
  });

  it("400 si un outil porte un champ secret (schéma strict)", async () => {
    const world = createHttpWorld();
    const response = await apply(world, {
      templateId: "fullstack",
      projects,
      tools: [{ ...docs, headers: { Authorization: "Bearer x" } }],
    });
    expect(response.status).toBe(400);
    expect(JSON.stringify(await json(response))).not.toContain("Bearer");
  });
});
