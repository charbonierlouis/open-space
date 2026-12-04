import { describe, expect, it } from "vitest";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { AGENT_COLORS } from "../domain/agent-palette";
import type { CustomProfileDraft } from "../domain/custom-profile";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { CreateCustomProfile } from "./create-custom-profile";
import { ListCatalogue } from "./list-catalogue";

const draft: CustomProfileDraft = {
  name: "Léa",
  jobTitle: "Relectrice de textes",
  instructions: "Tu relis les textes.",
  capabilities: ["read", "edit"],
  model: "haiku",
  color: AGENT_COLORS[1]!,
};

describe("CreateCustomProfile", () => {
  it("enregistre le profil dans l'entreprise", async () => {
    const world = createOrganisationWorld();
    const result = await new CreateCustomProfile(...world.deps).execute(draft);
    expect(result).toMatchObject({
      ok: true,
      value: { id: "id-1", name: "Léa", createdAt: 1_000 },
    });
    expect(world.uow.snapshot().customProfiles).toHaveLength(1);
  });

  it("refuse une entrée invalide sans rien enregistrer", async () => {
    const world = createOrganisationWorld();
    const result = await new CreateCustomProfile(...world.deps).execute({
      ...draft,
      capabilities: [],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "capabilities" } });
    expect(world.uow.snapshot().customProfiles).toHaveLength(0);
  });
});

describe("ListCatalogue", () => {
  it("sans profil personnel : le catalogue intégré seul", async () => {
    const world = createOrganisationWorld();
    const result = await new ListCatalogue(world.uow).execute();
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.value.map((profile) => profile.id)).toEqual(
      RECRUITMENT_CATALOGUE.map((profile) => profile.id),
    );
  });

  it("fusionne les profils personnels après le catalogue intégré, marqués « créés par vous »", async () => {
    const world = createOrganisationWorld();
    await new CreateCustomProfile(...world.deps).execute(draft);
    const result = await new ListCatalogue(world.uow).execute();
    if (!result.ok) throw new Error("lecture attendue");
    expect(result.value).toHaveLength(RECRUITMENT_CATALOGUE.length + 1);
    expect(result.value.at(-1)).toMatchObject({
      id: "id-1",
      createdByUser: true,
      category: "custom",
    });
  });
});
