import { describe, expect, it } from "vitest";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { modelChoiceToModel } from "../domain/model-choice";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { HireProfile } from "./hire-profile";

const profile = RECRUITMENT_CATALOGUE.find((candidate) => candidate.id === "reviewer")!;

const setup = async () => {
  const world = createOrganisationWorld();
  await world.put({ offices: [officeFixture()] });
  return { world, hire: new HireProfile(...world.deps) };
};

describe("HireProfile : le serveur construit la fiche (#299)", () => {
  it("résout un profil du catalogue intégré et rattache l'agent à son profil", async () => {
    const { world, hire } = await setup();
    const result = await hire.execute({ profileId: "reviewer", officeId: "office-1" });
    expect(result).toMatchObject({
      ok: true,
      value: {
        profileId: "reviewer",
        name: profile.draft.name,
        role: profile.draft.role,
        systemPrompt: profile.draft.systemPrompt,
        model: modelChoiceToModel(profile.recommendedModel),
        officeId: "office-1",
      },
    });
    expect(world.uow.snapshot().agents).toHaveLength(1);
  });

  it("prend le modèle demandé, sinon le modèle conseillé du profil", async () => {
    const { hire } = await setup();
    const chosen = await hire.execute({
      profileId: "reviewer",
      officeId: "office-1",
      model: "opus",
    });
    expect(chosen).toMatchObject({ ok: true, value: { model: "opus" } });
  });

  it("résout un profil personnalisé de l'entreprise", async () => {
    const { world, hire } = await setup();
    await world.uow.run((tx) =>
      tx.customProfiles.save({
        id: "perso-1",
        name: "Zoé",
        jobTitle: "Archiviste",
        instructions: "Classe les documents.",
        capabilities: ["read"],
        model: "sonnet",
        color: "#3b82f6",
        createdAt: 1,
      }),
    );
    const result = await hire.execute({ profileId: "perso-1", officeId: "office-1" });
    expect(result).toMatchObject({
      ok: true,
      value: { profileId: "perso-1", name: "Zoé", role: "Archiviste" },
    });
  });

  it("refuse un profil inconnu (unknown_reference), sans créer d'agent", async () => {
    const { world, hire } = await setup();
    expect(await hire.execute({ profileId: "inconnu", officeId: "office-1" })).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "profileId" },
    });
    expect(world.uow.snapshot().agents).toEqual([]);
  });

  it("refuse un profil déjà embauché, sans créer d'agent", async () => {
    const { world, hire } = await setup();
    await hire.execute({ profileId: "reviewer", officeId: "office-1" });
    expect(await hire.execute({ profileId: "reviewer", officeId: "office-1" })).toMatchObject({
      ok: false,
      error: { code: "profile_already_hired" },
    });
    expect(world.uow.snapshot().agents).toHaveLength(1);
  });
});
