import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, toolFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ApplyCompanyTemplate } from "./apply-company-template";

const fullstackProjects = { web: "boutique", api: "boutique-api" };

describe("ApplyCompanyTemplate", () => {
  it("« Développeur full stack » crée 2 bureaux et 4 agents, chacun dans son bureau", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
    });
    expect(result).toMatchObject({ ok: true });
    const { offices, agents } = world.uow.snapshot();
    expect(offices.map((office) => [office.name, office.workingDirectory])).toEqual([
      ["Studio Web", "boutique"],
      ["Atelier API", "boutique-api"],
    ]);
    expect(agents).toHaveLength(4);
    for (const agent of agents) {
      expect(offices.map((office) => office.id)).toContain(agent.officeId);
    }
  });

  it("tout ou rien : un projet invalide n'écrit aucun bureau ni agent", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: { web: "boutique", api: "../hors" },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(world.uow.snapshot().offices).toEqual([]);
    expect(world.uow.snapshot().agents).toEqual([]);
  });

  it("sans aucun projet (aucun bridge relié) : « Créateur de contenu » crée 2 bureaux et 4 agents, chaque bureau sans projet", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "content",
      projects: {},
    });
    expect(result).toEqual({ ok: true, value: { offices: 2, agents: 4 } });
    const { offices, agents } = world.uow.snapshot();
    expect(offices).toHaveLength(2);
    expect(agents).toHaveLength(4);
    for (const office of offices) expect(office.workingDirectory).toBe("");
  });

  it("un projet par bureau reste facultatif : les autres bureaux restent sans projet", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: { web: "boutique", api: "   " },
    });
    expect(result).toMatchObject({ ok: true });
    expect(world.uow.snapshot().offices.map((office) => office.workingDirectory)).toEqual([
      "boutique",
      "",
    ]);
  });

  it("refuse un modèle inconnu", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "inconnu",
      projects: {},
    });
    expect(result).toMatchObject({ ok: false, error: { code: "unknown_reference" } });
  });

  it("refuse une entreprise qui a déjà des bureaux", async () => {
    const world = createOrganisationWorld();
    await world.put({ offices: [officeFixture()] });
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
    });
    expect(result).toMatchObject({ ok: false, error: { code: "company_not_empty" } });
  });

  it("« Entreprise vide » ne crée rien et réussit", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "empty",
      projects: {},
    });
    expect(result).toMatchObject({ ok: true });
    expect(world.uow.snapshot().offices).toEqual([]);
  });
});

describe("ApplyCompanyTemplate : outils choisis à l'étape 3 (#116)", () => {
  const docs = {
    kind: "plugin" as const,
    name: "Documentation",
    path: "plugins/documentation",
  };

  it("ajoute les outils choisis à l'entreprise, avec les bureaux et les agents", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
      tools: [docs, { kind: "browser", name: "Navigateur" }],
    });
    expect(result).toMatchObject({ ok: true });
    expect(
      world.uow
        .snapshot()
        .tools.map((tool) => tool.id)
        .sort(),
    ).toEqual(["browser", "documentation"]);
    // Bureaux et agents créés en inherit : ils reçoivent tous les outils de l'entreprise.
    for (const entity of [...world.uow.snapshot().offices, ...world.uow.snapshot().agents]) {
      expect(entity.toolAccess).toEqual({ mode: "inherit" });
    }
  });

  it("la liste est facultative : sans elle, aucun outil", async () => {
    const world = createOrganisationWorld();
    await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
    });
    expect(world.uow.snapshot().tools).toEqual([]);
  });

  it("tout ou rien : un outil invalide n'écrit ni outil, ni bureau, ni agent", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
      tools: [docs, { ...docs, name: "Piégé", path: "../secret" }],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "path" } });
    const state = world.uow.snapshot();
    expect([state.tools, state.offices, state.agents]).toEqual([[], [], []]);
  });

  it("refuse deux outils de même identifiant (conflit), sans rien écrire", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
      tools: [docs, docs],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "tool_exists" } });
    expect(world.uow.snapshot().tools).toEqual([]);
    expect(world.uow.snapshot().offices).toEqual([]);
  });

  it("l'entreprise vide accepte aussi des outils", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "empty",
      projects: {},
      tools: [docs],
    });
    expect(result).toMatchObject({ ok: true });
    expect(world.uow.snapshot().tools).toEqual([expect.objectContaining({ id: "documentation" })]);
  });

  it("les outils déjà présents comptent pour l'unicité (conflit)", async () => {
    const world = createOrganisationWorld();
    await world.put({ tools: [toolFixture({ id: "documentation" })] });
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
      tools: [docs],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "tool_exists" } });
  });
});

describe("ApplyCompanyTemplate : profils d'origine (#299)", () => {
  it("chaque agent créé garde le profil dont il vient", async () => {
    const world = createOrganisationWorld();
    await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
    });
    const profiles = world.uow.snapshot().agents.map((agent) => agent.profileId);
    expect(profiles).toEqual(
      expect.arrayContaining(["frontend-developer", "qa-tester", "backend-developer", "reviewer"]),
    );
    expect(profiles.every((profileId) => profileId !== null)).toBe(true);
  });

  it("un profil déjà embauché dans l'entreprise n'est pas dupliqué par le modèle", async () => {
    const world = createOrganisationWorld();
    await world.put({
      agents: [agentFixture({ id: "deja", officeId: null, profileId: "frontend-developer" })],
    });
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: fullstackProjects,
    });
    expect(result).toEqual({ ok: true, value: { offices: 2, agents: 3 } });
    const agents = world.uow.snapshot().agents;
    expect(agents.filter((agent) => agent.profileId === "frontend-developer")).toHaveLength(1);
    expect(agents).toHaveLength(4);
  });
});
