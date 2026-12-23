import { describe, expect, it } from "vitest";
import { ControllableOrganisationApi } from "../../../testing/controllable-organisation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { createTestSession } from "../../../testing/organisation-session";
import type { OrganisationSession } from "./organisation-session";

const source = agentFixture({
  id: "src",
  officeId: "a",
  name: "Rose",
  profileId: "reviewer",
  requestableTools: ["Bash"],
  model: "opus",
});

const world = {
  offices: [
    officeFixture({ id: "a", name: "A", seats: 3 }),
    officeFixture({ id: "b", name: "B", seats: 1, slot: { x: 1, y: 0 } }),
  ],
  agents: [source],
};

const choices = { officeId: "b", name: "Alice", color: "#3b82f6" };

const setup = async () => {
  const api = new FakeOrganisationApi(structuredClone(world));
  const session = createTestSession(api);
  await session.load();
  return { api, session };
};

const namesIn = (session: OrganisationSession, officeId: string) =>
  (session.getState().agentsByOffice[officeId] ?? []).map((agent) => agent.name);

describe("OrganisationSession.duplicateAgent (#444)", () => {
  it("la copie rejoint son bureau sans rechargement", async () => {
    const { api, session } = await setup();
    const loads = api.listOfficesCalls;
    const result = await session.duplicateAgent("src", choices);
    expect(result).toMatchObject({ ok: true, value: { name: "Alice", model: "opus" } });
    expect(namesIn(session, "b")).toEqual(["Alice"]);
    expect(namesIn(session, "a")).toEqual(["Rose"]);
    expect(api.listOfficesCalls).toBe(loads);
  });

  it("envoie le modèle choisi sous sa forme d'API et l'accès aux outils", async () => {
    const { api, session } = await setup();
    await session.duplicateAgent("src", {
      ...choices,
      model: "default",
      toolAccess: { mode: "inherit" },
    });
    expect(api.duplicated).toEqual([
      { sourceId: "src", request: { ...choices, model: "", toolAccess: { mode: "inherit" } } },
    ]);
  });

  it("refuse hors état « prêt » (not_ready), sans appel", async () => {
    const api = new FakeOrganisationApi(world);
    const session = createTestSession(api);
    expect(await session.duplicateAgent("src", choices)).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(api.duplicated).toEqual([]);
  });

  it("bureau complet : refus sans appel, liste relue", async () => {
    const { api, session } = await setup();
    await session.duplicateAgent("src", choices);
    expect(await session.duplicateAgent("src", { ...choices, name: "Bilal" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "office_full" },
    });
    expect(api.duplicated).toHaveLength(1);
  });

  it("nom pris entre-temps : refus affiché et liste relue", async () => {
    const { api, session } = await setup();
    api.agents.push(agentFixture({ id: "2", officeId: "a", name: "Alice" }));
    expect(await session.duplicateAgent("src", choices)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_name_taken", message: "Ce nom est déjà pris." },
    });
    expect(namesIn(session, "a")).toEqual(["Rose", "Alice"]);
    expect(namesIn(session, "b")).toEqual([]);
  });

  it("source renvoyée pendant la saisie : refus et liste relue", async () => {
    const { api, session } = await setup();
    api.agents = [];
    expect(await session.duplicateAgent("src", choices)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found", message: "Cet agent n'existe plus." },
    });
    expect(namesIn(session, "a")).toEqual([]);
  });

  it("« indisponible » : relit la liste (la copie a pu être créée)", async () => {
    const { api, session } = await setup();
    api.duplicateFailure = { kind: "unavailable" };
    api.duplicatedDespiteFailure = true;
    expect(await session.duplicateAgent("src", choices)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    expect(namesIn(session, "b")).toEqual(["Alice"]);
  });

  it("outil retiré du bureau pendant la saisie : refus et liste relue", async () => {
    const { api, session } = await setup();
    api.companyToolIds = ["docs"];
    api.offices[1] = { ...api.offices[1]!, toolAccess: { mode: "explicit", toolIds: [] } };
    const result = await session.duplicateAgent("src", {
      ...choices,
      toolAccess: { mode: "explicit", toolIds: ["docs"] },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "toolIds" } });
    expect(session.getState().offices[1]?.toolAccess).toEqual({ mode: "explicit", toolIds: [] });
  });

  it("partage la file des recrutements : une création à la fois, drapeau « hiring »", async () => {
    const api = new ControllableOrganisationApi();
    const session = createTestSession(api);
    const loading = session.load();
    api.settleLoad(0, world.offices, world.agents);
    await loading;
    const first = session.duplicateAgent("src", { ...choices, officeId: "a" });
    const second = session.duplicateAgent("src", { ...choices, officeId: "a", name: "Bilal" });
    expect(session.getState().hiring).toBe(true);
    expect(api.duplicateRequests).toHaveLength(1);
    api.settleDuplication(0, agentFixture({ id: "c1", officeId: "a", name: "Alice" }));
    await first;
    await Promise.resolve();
    expect(api.duplicateRequests).toHaveLength(2);
    api.settleDuplication(1, agentFixture({ id: "c2", officeId: "a", name: "Bilal" }));
    await second;
    expect(session.getState().hiring).toBe(false);
  });
});
