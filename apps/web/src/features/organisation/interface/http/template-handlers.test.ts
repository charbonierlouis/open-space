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

  it("422 si un projet manque", async () => {
    const world = createHttpWorld();
    const response = await apply(world, { templateId: "content", projects: {} });
    expect(response.status).toBe(422);
  });

  it("400 sur clé inconnue ou projets mal formés", async () => {
    const world = createHttpWorld();
    expect((await apply(world, { templateId: "content", projects: {}, x: 1 })).status).toBe(400);
    expect((await apply(world, { templateId: "content", projects: { a: 1 } })).status).toBe(400);
    expect((await apply(world, { projects: {} })).status).toBe(400);
  });
});
