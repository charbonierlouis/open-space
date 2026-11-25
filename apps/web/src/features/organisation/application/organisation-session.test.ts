import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { LoadOrganisation } from "./load-organisation";
import { OpenOfficeFromBrowser } from "./open-office-from-browser";
import {
  INITIAL_ORGANISATION_STATE,
  OrganisationSession,
  selectFocusedOffice,
} from "./organisation-session";

const setup = (initial: ConstructorParameters<typeof FakeOrganisationApi>[0] = {}) => {
  const api = new FakeOrganisationApi(initial);
  const session = new OrganisationSession(
    new LoadOrganisation(api),
    new OpenOfficeFromBrowser(api),
  );
  return { api, session };
};

const two = {
  offices: [officeFixture({ id: "a", name: "A" }), officeFixture({ id: "b", name: "B" })],
  agents: [agentFixture({ id: "1", officeId: "a" })],
};

describe("OrganisationSession", () => {
  it("démarre en chargement, sans bureau, vue d'ensemble", () => {
    const { session } = setup();
    expect(session.getState()).toEqual(INITIAL_ORGANISATION_STATE);
    expect(INITIAL_ORGANISATION_STATE).toEqual({
      status: "loading",
      offices: [],
      agentsByOffice: {},
      focusedOfficeId: null,
    });
  });

  it("charge les bureaux et les agents (prêt)", async () => {
    const { session } = setup(two);
    await session.load();
    const state = session.getState();
    expect(state.status).toBe("ready");
    expect(state.offices.map((office) => office.id)).toEqual(["a", "b"]);
    expect(state.agentsByOffice["a"]?.map((agent) => agent.id)).toEqual(["1"]);
    expect(state.focusedOfficeId).toBeNull();
  });

  it("passe en « indisponible » sans bureau si l'API l'est", async () => {
    const { api, session } = setup(two);
    api.readFailure = { kind: "unavailable" };
    await session.load();
    expect(session.getState()).toEqual({ ...INITIAL_ORGANISATION_STATE, status: "unavailable" });
  });

  it("recharge après une panne : chargement puis prêt", async () => {
    const { api, session } = setup(two);
    api.readFailure = { kind: "unavailable" };
    await session.load();
    api.readFailure = null;
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));
    await session.load();
    expect(statuses).toEqual(["loading", "ready"]);
  });

  it("garde le focus d'un bureau toujours présent après rechargement, l'oublie sinon", async () => {
    const { api, session } = setup(two);
    await session.load();
    session.focusOffice("b");
    await session.load();
    expect(session.getState().focusedOfficeId).toBe("b");
    api.offices = api.offices.filter((office) => office.id !== "b");
    await session.load();
    expect(session.getState().focusedOfficeId).toBeNull();
  });

  it("cible un bureau, puis revient à la vue d'ensemble", async () => {
    const { session } = setup(two);
    await session.load();
    session.focusOffice("a");
    expect(selectFocusedOffice(session.getState())?.name).toBe("A");
    session.showFloor();
    expect(session.getState().focusedOfficeId).toBeNull();
    expect(selectFocusedOffice(session.getState())).toBeNull();
  });

  it("ignore le ciblage d'un bureau inconnu", async () => {
    const { session } = setup(two);
    await session.load();
    session.focusOffice("inconnu");
    expect(session.getState().focusedOfficeId).toBeNull();
  });

  it("ne notifie pas et garde le même état quand rien ne change", async () => {
    const { session } = setup(two);
    await session.load();
    let notifications = 0;
    session.subscribe(() => (notifications += 1));
    const before = session.getState();
    session.showFloor();
    session.focusOffice("inconnu");
    session.focusOffice("a");
    session.focusOffice("a");
    expect(notifications).toBe(1);
    expect(session.getState()).not.toBe(before);
    expect(session.getState()).toBe(session.getState());
  });

  it("se désabonne", async () => {
    const { session } = setup(two);
    await session.load();
    let notifications = 0;
    const unsubscribe = session.subscribe(() => (notifications += 1));
    unsubscribe();
    session.focusOffice("a");
    expect(notifications).toBe(0);
  });

  it("ouvre un bureau : il apparaît sans rechargement, sans agent, la vue reste inchangée", async () => {
    const { api, session } = setup(two);
    await session.load();
    const callsBefore = api.listOfficesCalls;
    const result = await session.openOffice({
      name: "Studio",
      workingDirectory: "studio",
      seats: 5,
    });
    expect(result.ok).toBe(true);
    const state = session.getState();
    expect(state.offices.map((office) => office.name)).toEqual(["A", "B", "Studio"]);
    expect(state.agentsByOffice["office-3"]).toEqual([]);
    expect(state.focusedOfficeId).toBeNull();
    expect(api.listOfficesCalls).toBe(callsBefore);
  });

  it("renvoie l'échec d'une création sans toucher à l'état", async () => {
    const { api, session } = setup(two);
    await session.load();
    const before = session.getState();
    api.createFailure = { kind: "rejected", code: "invalid", message: "Non.", field: "name" };
    const result = await session.openOffice({ name: "X", workingDirectory: "x", seats: 4 });
    expect(result).toEqual({
      ok: false,
      error: { kind: "rejected", message: "Non.", field: "name" },
    });
    expect(session.getState()).toBe(before);
  });

  it("refuse d'ouvrir un bureau tant que les données sont indisponibles (sans appeler l'API)", async () => {
    const { api, session } = setup();
    api.readFailure = { kind: "unavailable" };
    await session.load();
    const result = await session.openOffice({ name: "X", workingDirectory: "x", seats: 4 });
    expect(result).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(api.created).toEqual([]);
  });
});
