import { describe, expect, it, vi } from "vitest";
import { ControllableOrganisationApi } from "../../../testing/controllable-organisation-api";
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
    expect(result).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(api.created).toEqual([]);
  });

  it("refuse aussi pendant le chargement, sans appel ni relecture (échec distinct de « indisponible »)", async () => {
    const { api, session } = setup(two);
    const loading = session.load();
    const loadsBefore = api.listOfficesCalls;
    const result = await session.openOffice({ name: "X", workingDirectory: "x", seats: 4 });
    expect(result).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(api.created).toEqual([]);
    expect(api.listOfficesCalls).toBe(loadsBefore);
    await loading;
  });
});

describe("OrganisationSession — courses", () => {
  const A = officeFixture({ id: "a", name: "A" });
  const B = officeFixture({ id: "b", name: "B" });
  const C = officeFixture({ id: "c", name: "C" });
  const draft = { name: "C", workingDirectory: "c", seats: 4 };

  const controllable = () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
    );
    return { api, session };
  };
  const ids = (session: OrganisationSession) => session.getState().offices.map((o) => o.id);

  /** Session prête avec le bureau A (chargement n° 0 terminé). */
  const readyWithA = async () => {
    const setupResult = controllable();
    const first = setupResult.session.load();
    setupResult.api.settleLoad(0, [A]);
    await first;
    return setupResult;
  };

  it("ignore la réponse d'un load obsolète (arrivée après la plus récente)", async () => {
    const { api, session } = controllable();
    const old = session.load();
    const recent = session.load();
    api.settleLoad(1, [B]);
    await recent;
    api.settleLoad(0, [A]);
    await old;
    expect(session.getState().status).toBe("ready");
    expect(ids(session)).toEqual(["b"]);
  });

  it("ignore la réponse d'un load obsolète (arrivée avant la plus récente) : toujours en chargement", async () => {
    const { api, session } = controllable();
    const old = session.load();
    const recent = session.load();
    api.settleLoad(0, [A]);
    await old;
    expect(session.getState().status).toBe("loading");
    expect(ids(session)).toEqual([]);
    api.settleLoad(1, [B]);
    await recent;
    expect(ids(session)).toEqual(["b"]);
  });

  it("ignore l'échec d'un load obsolète", async () => {
    const { api, session } = controllable();
    const old = session.load();
    const recent = session.load();
    api.settleLoad(1, [B]);
    await recent;
    api.failLoad(0);
    await old;
    expect(session.getState().status).toBe("ready");
    expect(ids(session)).toEqual(["b"]);
  });

  it("création pendant un load : le bureau n'est pas ajouté à l'état « chargement », un rechargement le récupère", async () => {
    const { api, session } = await readyWithA();
    const creation = session.openOffice(draft);
    const reload = session.load();
    expect(session.getState().status).toBe("loading");
    api.settleCreation(0, C);
    const created = await creation;
    expect(created.ok).toBe(true);
    // Le chargement en cours a pu partir avant la création : on en relance un, qui le supplante.
    expect(api.loadCount).toBe(3);
    expect(ids(session)).toEqual(["a"]);
    api.settleLoad(1, [A]);
    await reload;
    expect(session.getState().status).toBe("loading");
    api.settleLoad(2, [A, C]);
    // Le rechargement lancé par `openOffice` n'est pas attendable : on attend son effet.
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(ids(session)).toEqual(["a", "c"]);
  });

  it("n'ajoute pas deux fois un bureau déjà présent dans l'état", async () => {
    const { api, session } = await readyWithA();
    const creation = session.openOffice(draft);
    const reload = session.load();
    api.settleLoad(1, [A, C]);
    await reload;
    expect(ids(session)).toEqual(["a", "c"]);
    api.settleCreation(0, C);
    expect((await creation).ok).toBe(true);
    expect(ids(session)).toEqual(["a", "c"]);
    expect(api.loadCount).toBe(2);
  });

  it("échec de load pendant une création : indisponible sans bureau, jamais un mélange", async () => {
    const { api, session } = await readyWithA();
    const creation = session.openOffice(draft);
    const reload = session.load();
    api.failLoad(1);
    await reload;
    expect(session.getState().status).toBe("unavailable");
    api.settleCreation(0, C);
    expect((await creation).ok).toBe(true);
    const state = session.getState();
    expect(state.status).toBe("unavailable");
    expect(state.offices).toEqual([]);
    expect(state.agentsByOffice).toEqual({});
  });

  it("création terminée après la panne d'un load : pas de rechargement automatique", async () => {
    const { api, session } = await readyWithA();
    const creation = session.openOffice(draft);
    const reload = session.load();
    api.failLoad(1);
    await reload;
    api.settleCreation(0, C);
    await creation;
    expect(api.loadCount).toBe(2);
  });

  it("recharge la liste en silence après une création « indisponible » (le bureau a pu être créé)", async () => {
    const { api, session } = setup(two);
    await session.load();
    api.createFailure = { kind: "unavailable" };
    api.createdDespiteFailure = true;
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));
    const result = await session.openOffice({ name: "Studio", workingDirectory: "s", seats: 4 });
    expect(result).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(session.getState().offices.map((office) => office.name)).toEqual(["A", "B", "Studio"]);
    expect(statuses).not.toContain("loading");
    expect(session.getState().status).toBe("ready");
  });

  it("garde l'état si le rechargement après une création « indisponible » échoue aussi", async () => {
    const { api, session } = setup(two);
    await session.load();
    const before = session.getState();
    api.createFailure = { kind: "unavailable" };
    api.readFailure = { kind: "unavailable" };
    await session.openOffice({ name: "Studio", workingDirectory: "s", seats: 4 });
    expect(session.getState()).toBe(before);
  });
});
