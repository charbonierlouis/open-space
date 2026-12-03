import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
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

  it("exige un projet pour chaque bureau du modèle", async () => {
    const world = createOrganisationWorld();
    const result = await new ApplyCompanyTemplate(...world.deps).execute({
      templateId: "fullstack",
      projects: { web: "boutique" },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "projects" } });
    expect(world.uow.snapshot().offices).toEqual([]);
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
