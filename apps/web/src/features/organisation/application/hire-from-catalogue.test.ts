import { CAPABILITY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { modelChoiceToModel } from "../domain/model-choice";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { HireFromCatalogue } from "./hire-from-catalogue";

const profile = RECRUITMENT_CATALOGUE[0]!;
const office = officeFixture({ id: "o1", seats: 3 });

const setup = (agents = [agentFixture({ id: "x", officeId: "o1", name: "Ada" })]) => {
  const api = new FakeOrganisationApi({ offices: [office], agents });
  return { api, hire: new HireFromCatalogue(api) };
};

describe("HireFromCatalogue", () => {
  it("envoie le profil par ses capacités, rattaché au bureau, et renvoie l'agent recruté", async () => {
    const { api, hire } = setup();
    const result = await hire.execute({
      profileId: profile.id,
      office,
      agents: api.agents,
    });
    // Le navigateur n'envoie que le profil : le serveur construit la fiche (#299).
    expect(api.hired).toEqual([
      {
        profileId: profile.id,
        model: modelChoiceToModel(profile.recommendedModel),
        officeId: "o1",
      },
    ]);
    expect(result.ok && result.value).toMatchObject({
      name: profile.draft.name,
      role: profile.draft.role,
      officeId: "o1",
    });
  });

  it("n'envoie jamais de fiche ni de liste d'outils brute (#187, #299)", async () => {
    const { api, hire } = setup();
    await hire.execute({ profileId: "reviewer", office, agents: api.agents });
    expect(api.hired[0]).not.toHaveProperty("capabilities");
    expect(api.hired[0]).not.toHaveProperty("systemPrompt");
    expect(api.hired[0]).not.toHaveProperty("allowedTools");
    expect(api.hired[0]).not.toHaveProperty("requestableTools");
    expect(api.hired[0]).not.toHaveProperty("toolApproval");
    // Le faux calcule la politique comme le serveur : l'agent recruté reste restreint.
    expect(api.agents.at(-1)?.requestableTools).toEqual([...CAPABILITY_TOOLS.commands]);
  });

  it("n'envoie que le profil : le serveur (autorité) construit la fiche et choisit le suffixe", async () => {
    const { api, hire } = setup([
      agentFixture({ id: "1", officeId: "o1", name: profile.draft.name }),
    ]);
    const result = await hire.execute({ profileId: profile.id, office, agents: api.agents });
    expect(api.hired[0]?.profileId).toBe(profile.id);
    expect(result.ok && result.value.name).toBe(`${profile.draft.name} (2)`);
  });

  it("état périmé : pas de double suffixe, le serveur numérote d'après ses propres agents", async () => {
    const { api, hire } = setup([
      agentFixture({ id: "1", officeId: "o1", name: profile.draft.name }),
      agentFixture({ id: "2", officeId: "o1", name: `${profile.draft.name} (2)` }),
    ]);
    const stale = api.agents.slice(0, 1);
    const result = await hire.execute({ profileId: profile.id, office, agents: stale });
    expect(api.hired[0]?.profileId).toBe(profile.id);
    expect(result.ok && result.value.name).toBe(`${profile.draft.name} (3)`);
  });

  it("refuse un profil déjà embauché dans l'entreprise sans appeler l'API (#299)", async () => {
    const { api, hire } = setup([
      agentFixture({ id: "x", officeId: "autre-bureau", profileId: profile.id }),
    ]);
    const result = await hire.execute({ profileId: profile.id, office, agents: api.agents });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "profile_already_hired" },
    });
    expect(api.hired).toEqual([]);
  });

  it("refuse un profil déjà embauché dans l'entreprise sans appeler l'API (#299)", async () => {
    const { api, hire } = setup([
      agentFixture({ id: "x", officeId: "autre-bureau", profileId: profile.id }),
    ]);
    const result = await hire.execute({ profileId: profile.id, office, agents: api.agents });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "profile_already_hired" },
    });
    expect(api.hired).toEqual([]);
  });

  it("refuse un profil inconnu sans appeler l'API", async () => {
    const { api, hire } = setup();
    const result = await hire.execute({ profileId: "inconnu", office, agents: [] });
    expect(result).toEqual({ ok: false, error: { kind: "unknown_profile" } });
    expect(api.hired).toEqual([]);
  });

  it("refuse un bureau plein (office_full du domaine) sans appeler l'API", async () => {
    const { api, hire } = setup();
    const full = [1, 2, 3].map((n) => agentFixture({ id: `a${n}`, officeId: "o1", name: `N${n}` }));
    const result = await hire.execute({ profileId: profile.id, office, agents: full });
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "office_full" } });
    expect(api.hired).toEqual([]);
  });

  it("ne compte que les agents du bureau fourni pour les postes libres", async () => {
    const { api, hire } = setup();
    const elsewhere = [1, 2, 3].map((n) => agentFixture({ id: `e${n}`, officeId: "autre" }));
    const result = await hire.execute({ profileId: profile.id, office, agents: elsewhere });
    expect(result.ok).toBe(true);
    expect(api.hired).toHaveLength(1);
  });

  it("renvoie le refus de l'API (message, champ, code dont office_full)", async () => {
    const { api, hire } = setup();
    api.hireFailure = {
      kind: "rejected",
      code: "office_full",
      message: "Le bureau n'a plus de place libre.",
    };
    expect(await hire.execute({ profileId: profile.id, office, agents: [] })).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "office_full",
        message: "Le bureau n'a plus de place libre.",
      },
    });
    api.hireFailure = { kind: "rejected", code: "invalid", message: "Non.", field: "name" };
    expect(await hire.execute({ profileId: profile.id, office, agents: [] })).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Non.", field: "name" },
    });
  });

  it("renvoie « indisponible » quand l'API l'est", async () => {
    const { api, hire } = setup();
    api.hireFailure = { kind: "unavailable" };
    expect(await hire.execute({ profileId: profile.id, office, agents: [] })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});

describe("HireFromCatalogue : modèle de l'agent (#125)", () => {
  it("embauche avec le modèle conseillé du profil par défaut", async () => {
    const { api, hire } = setup();
    await hire.execute({ profileId: "head-of-engineering", office, agents: api.agents });
    expect(api.hired[0]?.model).toBe("opus");
    api.hired.length = 0;
    await hire.execute({ profileId: "community-manager", office, agents: api.agents });
    expect(api.hired[0]?.model).toBe("haiku");
  });

  it("embauche avec le modèle choisi, y compris le modèle par défaut du compte (« »)", async () => {
    const { api, hire } = setup();
    await hire.execute({ profileId: profile.id, office, agents: api.agents, model: "opus" });
    await hire.execute({ profileId: profile.id, office, agents: [], model: "default" });
    expect(api.hired.map((request) => request.model)).toEqual(["opus", ""]);
  });
});

describe("HireFromCatalogue : profil créé par vous (#13)", () => {
  it("embauche un profil personnel avec ses consignes et ses capacités", async () => {
    const { api, hire } = setup();
    const created = await api.createCustomProfile({
      name: "Léa",
      jobTitle: "Relectrice de textes",
      instructions: "Tu relis les textes.",
      capabilities: ["read", "commands"],
      model: "haiku",
      color: "#3b82f6",
    });
    if (!created.ok) throw new Error("création attendue");
    const result = await hire.execute({ profileId: created.value.id, office, agents: api.agents });
    expect(api.hired[0]).toEqual({ profileId: created.value.id, model: "haiku", officeId: "o1" });
    expect(result.ok && result.value).toMatchObject({
      name: "Léa",
      systemPrompt: "Tu relis les textes.",
      profileId: created.value.id,
    });
    // Seule la lecture est auto-approuvée : calculé comme le serveur, depuis les capacités.
    expect(api.agents.at(-1)).toMatchObject({
      allowedTools: ["Read", "Glob", "Grep", "LS"],
      requestableTools: [...CAPABILITY_TOOLS.commands],
      toolApproval: "ask_always",
    });
  });

  it("profil inconnu même après lecture du catalogue personnel", async () => {
    const { api, hire } = setup();
    expect(await hire.execute({ profileId: "nope", office, agents: api.agents })).toEqual({
      ok: false,
      error: { kind: "unknown_profile" },
    });
  });
});
