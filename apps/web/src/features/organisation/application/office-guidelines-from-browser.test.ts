import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { officeFixture } from "../../../testing/organisation-fixtures";
import { createTestSession } from "../../../testing/organisation-session";

// Consignes de bureau (#445) : écritures depuis le navigateur, jusqu'à l'état partagé.

const offices = () => [
  officeFixture({ id: "a", guidelines: [{ id: "g-1", text: "TDD" }] }),
  officeFixture({ id: "b", slot: { x: 1, y: 0 } }),
];

const setup = async () => {
  const api = new FakeOrganisationApi({ offices: offices() });
  const session = createTestSession(api);
  await session.load();
  const guidelines = () => session.getState().offices[0]?.guidelines;
  return { api, session, guidelines };
};

describe("consignes de bureau dans la session (#445)", () => {
  it("ajoute, modifie et supprime : l'état suit sans recharger la liste", async () => {
    const { api, session, guidelines } = await setup();
    const added = await session.addOfficeGuideline("a", "  DDD ");
    expect(added.ok).toBe(true);
    expect(guidelines()?.map((g) => g.text)).toEqual(["TDD", "DDD"]);
    expect(await session.reviseOfficeGuideline("a", "g-1", "Tests d'abord")).toMatchObject({
      ok: true,
    });
    expect(guidelines()?.map((g) => g.text)).toEqual(["Tests d'abord", "DDD"]);
    expect(await session.removeOfficeGuideline("a", "g-1")).toMatchObject({ ok: true });
    expect(guidelines()?.map((g) => g.text)).toEqual(["DDD"]);
    expect(session.getState().offices).toHaveLength(2);
    expect(api.listOfficesCalls).toBe(1);
  });

  it("refuse un texte invalide avec son message, sans appel", async () => {
    const { api, session } = await setup();
    const message = "La consigne est vide. Écrivez une règle, puis enregistrez.";
    const refused = { ok: false, error: { kind: "invalid", message } };
    expect(await session.addOfficeGuideline("a", " ")).toEqual(refused);
    expect(await session.reviseOfficeGuideline("a", "g-1", "")).toEqual(refused);
    expect(api.guidelineWrites).toEqual([]);
  });

  it("refuse hors état prêt, sans appel", async () => {
    const api = new FakeOrganisationApi({ offices: offices() });
    const session = createTestSession(api);
    const refused = { ok: false, error: { kind: "not_ready" } };
    expect(await session.addOfficeGuideline("a", "X")).toEqual(refused);
    expect(await session.reviseOfficeGuideline("a", "g-1", "X")).toEqual(refused);
    expect(await session.removeOfficeGuideline("a", "g-1")).toEqual(refused);
    expect(api.guidelineWrites).toEqual([]);
  });

  it("panne : l'échec revient au composant, la liste est relue", async () => {
    const { api, session, guidelines } = await setup();
    api.guidelineFailure = { kind: "unavailable" };
    expect(await session.addOfficeGuideline("a", "DDD")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    expect(guidelines()).toHaveLength(1);
    expect(api.listOfficesCalls).toBe(2);
  });

  it("consigne supprimée ailleurs : refus transmis et liste relue", async () => {
    const { api, session, guidelines } = await setup();
    api.offices = offices().map((office) => ({ ...office, guidelines: [] }));
    expect(await session.removeOfficeGuideline("a", "g-1")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Consigne introuvable." },
    });
    expect(guidelines()).toEqual([]);
  });

  it("limite atteinte depuis un autre onglet : la liste est relue", async () => {
    const { api, session, guidelines } = await setup();
    const full = Array.from({ length: 20 }, (_, i) => ({ id: `g-${i}`, text: "Règle" }));
    api.offices = offices().map((office) => ({ ...office, guidelines: full }));
    expect(await session.addOfficeGuideline("a", "De trop")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "guideline_limit_reached" },
    });
    expect(guidelines()).toHaveLength(20);
  });

  it("un refus sans état périmé (session perdue) ne relit rien", async () => {
    const { api, session } = await setup();
    api.guidelineFailure = {
      kind: "rejected",
      code: "unauthenticated",
      message: "Authentification requise.",
    };
    expect(await session.addOfficeGuideline("a", "DDD")).toMatchObject({
      ok: false,
      error: { code: "unauthenticated" },
    });
    expect(api.listOfficesCalls).toBe(1);
  });
});
