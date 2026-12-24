import { describe, expect, it, vi } from "vitest";
import { ControllableOrganisationApi } from "../../../testing/controllable-organisation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { modelChoiceToModel } from "../domain/model-choice";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { AlwaysAllowFromBrowser } from "./always-allow-from-browser";
import { BreakRoomFromBrowser } from "./break-room-from-browser";
import { AgentGroupsFromBrowser } from "./agent-groups-from-browser";
import { DuplicateAgentFromBrowser } from "./duplicate-agent-from-browser";
import { ChangeAgentModelFromBrowser } from "./change-agent-model-from-browser";
import { ChangeOfficeFromBrowser } from "./change-office-from-browser";
import { CloseOfficeFromBrowser } from "./close-office-from-browser";
import { DismissAgentFromBrowser } from "./dismiss-agent-from-browser";
import { HireFromCatalogue } from "./hire-from-catalogue";
import { LoadOrganisation } from "./load-organisation";
import { TaskCommandsFromBrowser } from "./task-commands-from-browser";
import { OpenOfficeFromBrowser } from "./open-office-from-browser";
import { RestrictAgentFromBrowser } from "./restrict-agent-from-browser";
import { SetAgentPermissionsFromBrowser } from "./set-agent-permissions-from-browser";
import { ReviseAgentFromBrowser } from "./revise-agent-from-browser";
import {
  INITIAL_ORGANISATION_STATE,
  OrganisationSession,
  selectFocusedOffice,
  selectFreeSlots,
} from "./organisation-session";

const setup = (initial: ConstructorParameters<typeof FakeOrganisationApi>[0] = {}) => {
  const api = new FakeOrganisationApi(initial);
  const session = new OrganisationSession(
    new LoadOrganisation(api),
    new OpenOfficeFromBrowser(api),
    new ChangeOfficeFromBrowser(api),
    new CloseOfficeFromBrowser(api),
    new HireFromCatalogue(api),
    new ReviseAgentFromBrowser(api),
    new DismissAgentFromBrowser(api),
    new TaskCommandsFromBrowser(api),
    new ChangeAgentModelFromBrowser(api),
    new RestrictAgentFromBrowser(api),
    new SetAgentPermissionsFromBrowser(api),
    new AlwaysAllowFromBrowser(api),
    new BreakRoomFromBrowser(api),
    new DuplicateAgentFromBrowser(api),
    new AgentGroupsFromBrowser(api),
  );
  return { api, session };
};

const two = {
  offices: [
    officeFixture({ id: "a", name: "A" }),
    officeFixture({ id: "b", name: "B", slot: { x: 1, y: 0 } }),
  ],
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
      hiring: false,
      tasks: [],
      tasksStatus: "ready",
      tasksTruncated: false,
      breakRoom: null,
      groups: [],
      groupsStatus: "ready",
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

  it("le bureau ouvert sans emplacement reçoit le premier emplacement libre voisin", async () => {
    const { session } = setup(two);
    await session.load();
    const result = await session.openOffice({ name: "C", workingDirectory: "c", seats: 4 });
    expect(result.ok && result.value.slot).toEqual({ x: 0, y: -1 });
    expect(session.getState().offices.map((office) => office.slot)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: -1 },
    ]);
  });

  it("refuse l'emplacement pris ou non voisin avec le message de l'API, données inchangées (relues)", async () => {
    const { session } = setup(two);
    await session.load();
    const before = session.getState();
    const taken = await session.openOffice({
      name: "C",
      workingDirectory: "c",
      seats: 4,
      slot: { x: 1, y: 0 },
    });
    expect(taken).toMatchObject({ ok: false, error: { kind: "rejected" } });
    const apart = await session.openOffice({
      name: "C",
      workingDirectory: "c",
      seats: 4,
      slot: { x: 9, y: 9 },
    });
    expect(apart).toMatchObject({ ok: false, error: { kind: "rejected" } });
    expect(session.getState()).toEqual(before);
  });

  it("selectFreeSlots : les emplacements libres déduits des bureaux de l'état", async () => {
    const { session } = setup(two);
    expect(selectFreeSlots(session.getState())).toEqual([{ x: 0, y: 0 }]);
    await session.load();
    expect(selectFreeSlots(session.getState())).toEqual([
      { x: 0, y: -1 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: -1 },
      { x: 2, y: 0 },
      { x: 1, y: 1 },
    ]);
  });

  it("renvoie l'échec d'une création sans toucher à l'état", async () => {
    const { api, session } = setup(two);
    await session.load();
    const before = session.getState();
    api.createFailure = { kind: "rejected", code: "invalid", message: "Non.", field: "name" };
    const result = await session.openOffice({ name: "X", workingDirectory: "x", seats: 4 });
    expect(result).toEqual({
      ok: false,
      error: { kind: "rejected", code: "invalid", message: "Non.", field: "name" },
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
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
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

  it("relit la liste en silence après un refus slot_taken (l'autre onglet a créé le bureau)", async () => {
    const { api, session } = setup(two);
    await session.load();
    // Un autre onglet prend la cellule (0, -1) : l'état local la croit encore libre.
    api.offices.push(officeFixture({ id: "c", name: "C", slot: { x: 0, y: -1 } }));
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));
    const result = await session.openOffice({
      name: "Studio",
      workingDirectory: "s",
      seats: 4,
      slot: { x: 0, y: -1 },
    });
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "slot_taken" } });
    expect(session.getState().offices.map((office) => office.id)).toEqual(["a", "b", "c"]);
    expect(selectFreeSlots(session.getState())).not.toContainEqual({ x: 0, y: -1 });
    expect(statuses).not.toContain("loading");
  });

  it("relit la liste en silence après un refus slot_not_adjacent", async () => {
    const { api, session } = setup(two);
    await session.load();
    api.offices.push(officeFixture({ id: "c", name: "C", slot: { x: 0, y: -1 } }));
    const result = await session.openOffice({
      name: "Studio",
      workingDirectory: "s",
      seats: 4,
      slot: { x: 9, y: 9 },
    });
    expect(result).toMatchObject({ ok: false, error: { code: "slot_not_adjacent" } });
    expect(session.getState().offices.map((office) => office.id)).toEqual(["a", "b", "c"]);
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

describe("OrganisationSession — recrutement", () => {
  const profile = RECRUITMENT_CATALOGUE[0]!;
  const roomy = {
    offices: [
      officeFixture({ id: "a", name: "A", seats: 3 }),
      officeFixture({ id: "b", name: "B", seats: 3 }),
    ],
    agents: [agentFixture({ id: "1", officeId: "a", name: "Ada" })],
  };
  const hired = (session: OrganisationSession, officeId: string) =>
    session.getState().agentsByOffice[officeId]?.map((agent) => agent.name);

  it("recrute : l'agent rejoint son bureau (après les autres) sans rechargement, vue inchangée", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    session.focusOffice("b");
    const loads = api.listOfficesCalls;
    const result = await session.hireAgent(profile.id, "a");
    expect(result.ok && result.value.officeId).toBe("a");
    expect(hired(session, "a")).toEqual(["Ada", profile.draft.name]);
    expect(hired(session, "b")).toEqual([]);
    expect(session.getState().focusedOfficeId).toBe("b");
    expect(api.listOfficesCalls).toBe(loads);
  });

  it("un profil ne s'embauche qu'une fois : le second recrutement est refusé (#299)", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    await session.hireAgent(profile.id, "b");
    expect(await session.hireAgent(profile.id, "b")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "profile_already_hired" },
    });
    expect(hired(session, "b")).toEqual([profile.draft.name]);
    expect(api.hired).toHaveLength(1);
  });

  it("refuse hors état « prêt », sans appel ni relecture", async () => {
    const { api, session } = setup(roomy);
    const loading = session.load();
    const loads = api.listOfficesCalls;
    expect(await session.hireAgent(profile.id, "a")).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    await loading;
    api.readFailure = { kind: "unavailable" };
    await session.load();
    expect(await session.hireAgent(profile.id, "a")).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(api.hired).toEqual([]);
    expect(api.listOfficesCalls).toBe(loads + 1);
  });

  it("refuse un bureau inconnu ou un profil inconnu sans appel", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    expect(await session.hireAgent(profile.id, "zzz")).toMatchObject({
      ok: false,
      error: { kind: "rejected" },
    });
    expect(await session.hireAgent("inconnu", "a")).toEqual({
      ok: false,
      error: { kind: "unknown_profile" },
    });
    expect(api.hired).toEqual([]);
  });

  it("refuse un bureau plein sans appel, état inchangé", async () => {
    const { api, session } = setup({
      offices: [officeFixture({ id: "a", seats: 3 })],
      agents: [1, 2, 3].map((n) => agentFixture({ id: `${n}`, officeId: "a", name: `N${n}` })),
    });
    await session.load();
    const before = session.getState();
    const result = await session.hireAgent(profile.id, "a");
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "office_full" } });
    expect(api.hired).toEqual([]);
    expect(session.getState()).toEqual(before);
  });

  it("office_full décidé localement (état périmé) : la liste est relue, l'utilisateur n'est pas bloqué", async () => {
    const { api, session } = setup({
      offices: [officeFixture({ id: "a", seats: 3 })],
      agents: [1, 2, 3].map((n) => agentFixture({ id: `${n}`, officeId: "a", name: `N${n}` })),
    });
    await session.load();
    // Un agent a été renvoyé ailleurs : le serveur a un poste libre, pas notre état.
    api.agents.pop();
    const first = await session.hireAgent(profile.id, "a");
    expect(first).toMatchObject({ ok: false, error: { code: "office_full" } });
    expect(hired(session, "a")).toEqual(["N1", "N2"]);
    expect(api.hired).toEqual([]);
    expect(await session.hireAgent(profile.id, "a")).toMatchObject({ ok: true });
  });

  it("office_full renvoyé par l'API (autre onglet) : refus affiché et liste relue", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    // Deux agents arrivés par ailleurs : le bureau « a » est plein côté serveur.
    api.agents.push(
      agentFixture({ id: "2", officeId: "a", name: "B" }),
      agentFixture({ id: "3", officeId: "a", name: "C" }),
    );
    const result = await session.hireAgent(profile.id, "a");
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "office_full" } });
    expect(hired(session, "a")).toEqual(["Ada", "B", "C"]);
  });

  it("profile_already_hired renvoyé par l'API (autre onglet) : refus affiché et liste relue", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    // Le profil a été embauché depuis un autre onglet : seul le serveur le sait.
    api.agents.push(agentFixture({ id: "2", officeId: "a", name: "B", profileId: profile.id }));
    api.hireFailure = {
      kind: "rejected",
      code: "profile_already_hired",
      message: "Ce profil est déjà embauché dans votre entreprise.",
    };
    const result = await session.hireAgent(profile.id, "a");
    expect(result).toMatchObject({ ok: false, error: { code: "profile_already_hired" } });
    expect(hired(session, "a")).toEqual(["Ada", "B"]);
  });

  it("renvoie un refus 4xx sans toucher à l'état", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    const before = session.getState();
    api.hireFailure = { kind: "rejected", code: "invalid", message: "Non.", field: "name" };
    expect(await session.hireAgent(profile.id, "a")).toMatchObject({
      ok: false,
      error: { kind: "rejected", message: "Non." },
    });
    expect(session.getState()).toEqual(before);
  });

  it("relit la liste en silence après un recrutement « indisponible » (l'agent a pu être recruté)", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    api.hireFailure = { kind: "unavailable" };
    api.hiredDespiteFailure = true;
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));
    const result = await session.hireAgent(profile.id, "b");
    expect(result).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(hired(session, "b")).toEqual([profile.draft.name]);
    expect(statuses).not.toContain("loading");
  });

  it("garde l'état si la relecture après « indisponible » échoue aussi", async () => {
    const { api, session } = setup(roomy);
    await session.load();
    const before = session.getState();
    api.hireFailure = { kind: "unavailable" };
    api.readFailure = { kind: "unavailable" };
    await session.hireAgent(profile.id, "b");
    expect(session.getState()).toEqual(before);
  });
});

describe("OrganisationSession — recrutement refusé : bureau supprimé côté serveur", () => {
  const profile = RECRUITMENT_CATALOGUE[0]!;

  it("unknown_reference de l'API : refus affiché et liste relue (le bureau disparaît)", async () => {
    const api = new FakeOrganisationApi({
      offices: [
        officeFixture({ id: "a", name: "A", seats: 3 }),
        officeFixture({ id: "b", seats: 3 }),
      ],
    });
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    await session.load();
    // Un autre onglet supprime le bureau « a » : le nôtre le croit encore ouvert.
    api.offices = api.offices.filter((office) => office.id !== "a");
    const reads = api.listOfficesCalls;
    const result = await session.hireAgent(profile.id, "a");
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "unknown_reference" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(session.getState().offices.map((office) => office.id)).toEqual(["b"]);
  });
});

describe("OrganisationSession — recrutement et courses", () => {
  const profile = RECRUITMENT_CATALOGUE[0]!;
  const A = officeFixture({ id: "a", name: "A", seats: 3 });
  const hiredAgent = (id: string, name = profile.draft.name) =>
    agentFixture({ id, name, officeId: "a" });

  const controllable = async () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    const first = session.load();
    api.settleLoad(0, [A]);
    await first;
    return { api, session };
  };
  const names = (session: OrganisationSession) =>
    session.getState().agentsByOffice["a"]?.map((agent) => agent.name);

  it("recrutement pendant un load : pas ajouté à l'état « chargement », un rechargement le récupère", async () => {
    const { api, session } = await controllable();
    const hiring = session.hireAgent(profile.id, "a");
    const reload = session.load();
    api.settleHire(0, hiredAgent("n1"));
    expect((await hiring).ok).toBe(true);
    expect(session.getState().status).toBe("loading");
    expect(api.loadCount).toBe(3);
    api.settleLoad(1, [A]);
    await reload;
    api.settleLoad(2, [A], [hiredAgent("n1")]);
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(names(session)).toEqual([profile.draft.name]);
  });

  it("n'ajoute pas deux fois un agent déjà présent (récupéré par un load pendant le recrutement)", async () => {
    const { api, session } = await controllable();
    const hiring = session.hireAgent(profile.id, "a");
    const reload = session.load();
    api.settleLoad(1, [A], [hiredAgent("n1")]);
    await reload;
    api.settleHire(0, hiredAgent("n1"));
    expect((await hiring).ok).toBe(true);
    expect(names(session)).toEqual([profile.draft.name]);
    expect(api.loadCount).toBe(2);
  });

  it("recrutement terminé après la panne d'un load : état indisponible conservé, aucun rechargement", async () => {
    const { api, session } = await controllable();
    const hiring = session.hireAgent(profile.id, "a");
    const reload = session.load();
    api.failLoad(1);
    await reload;
    api.settleHire(0, hiredAgent("n1"));
    expect((await hiring).ok).toBe(true);
    const state = session.getState();
    expect(state.status).toBe("unavailable");
    expect(state.offices).toEqual([]);
    expect(state.agentsByOffice).toEqual({});
    expect(api.loadCount).toBe(2);
  });

  it("n'ajoute pas l'agent si son bureau a disparu entre-temps", async () => {
    const { api, session } = await controllable();
    const hiring = session.hireAgent(profile.id, "a");
    const reload = session.load();
    api.settleLoad(1, []);
    await reload;
    api.settleHire(0, hiredAgent("n1"));
    await hiring;
    expect(session.getState().agentsByOffice).toEqual({});
  });

  it("deux recrutements simultanés du même profil : le second attend le premier, noms distincts", async () => {
    const { api, session } = await controllable();
    const first = session.hireAgent(profile.id, "a");
    const second = session.hireAgent(profile.id, "a");
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    expect(api.hireRequests[0]?.profileId).toBe(profile.id);
    api.settleHire(0, hiredAgent("n1"));
    await first;
    await vi.waitFor(() => expect(api.hireCount).toBe(2));
    expect(api.hireRequests[1]?.profileId).toBe(profile.id);
    api.settleHire(1, hiredAgent("n2", `${profile.draft.name} (2)`));
    await second;
    expect(names(session)).toEqual([profile.draft.name, `${profile.draft.name} (2)`]);
  });

  it("le dernier poste n'est pas visé deux fois : le second recrutement est refusé sans appel", async () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    const loading = session.load();
    api.settleLoad(
      0,
      [A],
      [
        agentFixture({ id: "1", officeId: "a", name: "N1" }),
        agentFixture({ id: "2", officeId: "a", name: "N2" }),
      ],
    );
    await loading;
    const first = session.hireAgent(profile.id, "a");
    const second = session.hireAgent(profile.id, "a");
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    api.settleHire(0, hiredAgent("n1"));
    await first;
    // Refus local : la liste est relue (état peut-être périmé).
    await vi.waitFor(() => expect(api.loadCount).toBe(2));
    api.settleLoad(1, [A]);
    expect(await second).toMatchObject({ ok: false, error: { code: "office_full" } });
    expect(api.hireCount).toBe(1);
  });

  describe("file de recrutements : les échecs ne bloquent pas la suite", () => {
    const reject = { kind: "rejected", code: "invalid", message: "Non.", field: "name" } as const;

    it("premier recrutement refusé (rejected) : le second s'exécute", async () => {
      const { api, session } = await controllable();
      const first = session.hireAgent(profile.id, "a");
      const second = session.hireAgent(profile.id, "a");
      await vi.waitFor(() => expect(api.hireCount).toBe(1));
      api.failHire(0, reject);
      expect(await first).toMatchObject({
        ok: false,
        error: { kind: "rejected", message: "Non." },
      });
      await vi.waitFor(() => expect(api.hireCount).toBe(2));
      // Rien n'a été recruté : le second reprend le nom de base.
      expect(api.hireRequests[1]?.profileId).toBe(profile.id);
      api.settleHire(1, hiredAgent("n2"));
      expect(await second).toMatchObject({ ok: true });
      expect(names(session)).toEqual([profile.draft.name]);
    });

    it("premier recrutement « indisponible » : la liste est relue avant que le second ne parte", async () => {
      const { api, session } = await controllable();
      const first = session.hireAgent(profile.id, "a");
      const second = session.hireAgent(profile.id, "a");
      await vi.waitFor(() => expect(api.hireCount).toBe(1));
      api.failHire(0, { kind: "unavailable" });
      // Relecture silencieuse : le second attend toujours (aucun appel de plus).
      await vi.waitFor(() => expect(api.loadCount).toBe(2));
      expect(api.hireCount).toBe(1);
      // La réponse perdue avait pourtant abouti côté serveur.
      api.settleLoad(1, [A], [hiredAgent("n1")]);
      expect(await first).toEqual({ ok: false, error: { kind: "unavailable" } });
      await vi.waitFor(() => expect(api.hireCount).toBe(2));
      expect(api.hireRequests[1]?.profileId).toBe(profile.id);
      api.settleHire(1, hiredAgent("n2", `${profile.draft.name} (2)`));
      expect(await second).toMatchObject({ ok: true });
      expect(names(session)).toEqual([profile.draft.name, `${profile.draft.name} (2)`]);
    });

    it("promesse rejetée par l'adapter : l'appelant la reçoit, le recrutement suivant s'exécute et la file se vide", async () => {
      const { api, session } = await controllable();
      const first = session.hireAgent(profile.id, "a");
      const second = session.hireAgent(profile.id, "a");
      const failure = new Error("adapter défaillant");
      // Attaché tout de suite : pas de rejet non géré pendant l'attente.
      const firstOutcome = first.then(
        () => "résolu",
        (error: unknown) => error,
      );
      await vi.waitFor(() => expect(api.hireCount).toBe(1));
      api.rejectHire(0, failure);
      expect(await firstOutcome).toBe(failure);
      await vi.waitFor(() => expect(api.hireCount).toBe(2));
      api.settleHire(1, hiredAgent("n2"));
      expect(await second).toMatchObject({ ok: true });
      // File vide : un nouveau recrutement part tout de suite, sans attendre.
      const third = session.hireAgent(profile.id, "a");
      await vi.waitFor(() => expect(api.hireCount).toBe(3));
      api.settleHire(2, hiredAgent("n3", `${profile.draft.name} (2)`));
      expect(await third).toMatchObject({ ok: true });
    });

    it("trois recrutements en file partent un par un, dans l'ordre", async () => {
      const { api, session } = await controllable();
      const results = [1, 2, 3].map(() => session.hireAgent(profile.id, "a"));
      const base = profile.draft.name;
      const expected = [base, `${base} (2)`, `${base} (3)`];
      for (const [index, name] of expected.entries()) {
        await vi.waitFor(() => expect(api.hireCount).toBe(index + 1));
        // Les suivants attendent : un seul appel en cours à la fois.
        // Chaque requête ne porte que le profil : le serveur construit la fiche et choisit le suffixe.
        expect(api.hireRequests.map((request) => request.profileId)).toEqual(
          Array.from({ length: index + 1 }, () => profile.id),
        );
        api.settleHire(index, hiredAgent(`n${index + 1}`, name));
        expect(await results[index]).toMatchObject({ ok: true, value: { name } });
      }
      expect(names(session)).toEqual(expected);
    });
  });
});

describe("OrganisationSession — recrutement en cours (`hiring`)", () => {
  const profile = RECRUITMENT_CATALOGUE[0]!;
  const A = officeFixture({ id: "a", name: "A", seats: 3 });
  const hiredAgent = (id: string) => agentFixture({ id, name: profile.draft.name, officeId: "a" });
  const controllable = async () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    const first = session.load();
    api.settleLoad(0, [A]);
    await first;
    return { api, session };
  };

  it("est vrai pendant un recrutement, faux dès que le résultat est rendu", async () => {
    const { api, session } = await controllable();
    const seen: boolean[] = [];
    session.subscribe(() => seen.push(session.getState().hiring));
    const hiring = session.hireAgent(profile.id, "a");
    expect(session.getState().hiring).toBe(true);
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    api.settleHire(0, hiredAgent("n1"));
    await hiring;
    expect(session.getState().hiring).toBe(false);
    expect(seen).toContain(true);
  });

  it("repasse à faux après un refus", async () => {
    const { api, session } = await controllable();
    const hiring = session.hireAgent(profile.id, "a");
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    api.failHire(0, { kind: "unavailable" });
    await vi.waitFor(() => expect(api.loadCount).toBe(2));
    api.settleLoad(1, [A]);
    await hiring;
    expect(session.getState().hiring).toBe(false);
  });

  it("reste vrai tant que la file de recrutements n'est pas vidée", async () => {
    const { api, session } = await controllable();
    const first = session.hireAgent(profile.id, "a");
    const second = session.hireAgent(profile.id, "a");
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    api.settleHire(0, hiredAgent("n1"));
    await first;
    expect(session.getState().hiring).toBe(true);
    await vi.waitFor(() => expect(api.hireCount).toBe(2));
    api.settleHire(1, hiredAgent("n2"));
    await second;
    expect(session.getState().hiring).toBe(false);
  });

  it("survit à un chargement qui aboutit ou échoue pendant le recrutement", async () => {
    const { api, session } = await controllable();
    const hiring = session.hireAgent(profile.id, "a");
    const reload = session.load();
    api.settleLoad(1, [A]);
    await reload;
    expect(session.getState().hiring).toBe(true);
    const failing = session.load();
    api.failLoad(2);
    await failing.catch(() => undefined);
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    api.settleHire(0, hiredAgent("n1"));
    await hiring;
    expect(session.getState().hiring).toBe(false);
  });
});

describe("OrganisationSession — modifier et fermer un bureau (#44)", () => {
  it("renomme un bureau sans recharger la liste", async () => {
    const { api, session } = setup(two);
    await session.load();
    const result = await session.updateOffice("a", { name: "Studio" });
    expect(result).toMatchObject({ ok: true, value: { id: "a", name: "Studio" } });
    expect(session.getState().offices.map((office) => office.name)).toEqual(["Studio", "B"]);
    expect(api.listOfficesCalls).toBe(1);
  });

  it("change l'ambiance d'un bureau dans l'état", async () => {
    const { session } = setup(two);
    await session.load();
    await session.updateOffice("b", { ambiance: "garden" });
    expect(session.getState().offices.map((office) => office.ambiance)).toEqual([
      "light_wood",
      "garden",
    ]);
  });

  it("refuse hors état prêt, sans appel", async () => {
    const { api, session } = setup(two);
    expect(await session.updateOffice("a", { name: "X" })).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(await session.closeOffice("a")).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(api.updated).toEqual([]);
    expect(api.closed).toEqual([]);
  });

  it("refuse une saisie invalide sans appel ni relecture", async () => {
    const { api, session } = setup(two);
    await session.load();
    const result = await session.updateOffice("a", { name: "  " });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(api.updated).toEqual([]);
    expect(api.listOfficesCalls).toBe(1);
  });

  it("relit la liste quand le bureau n'existe plus côté serveur", async () => {
    const { api, session } = setup(two);
    await session.load();
    api.offices = api.offices.filter((office) => office.id !== "b");
    const result = await session.updateOffice("b", { name: "X" });
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "not_found" } });
    expect(session.getState().offices.map((office) => office.id)).toEqual(["a"]);
  });

  it("relit la liste quand le serveur n'a pas répondu (la modification a pu passer)", async () => {
    const { api, session } = setup(two);
    await session.load();
    api.updateFailure = { kind: "unavailable" };
    const result = await session.updateOffice("a", { name: "X" });
    expect(result).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(api.listOfficesCalls).toBe(2);
  });

  it("ferme un bureau vide : il disparaît de l'état avec son effectif, sans recharger", async () => {
    const { api, session } = setup(two);
    await session.load();
    expect(await session.closeOffice("b")).toEqual({ ok: true, value: undefined });
    const state = session.getState();
    expect(state.offices.map((office) => office.id)).toEqual(["a"]);
    expect(Object.keys(state.agentsByOffice)).toEqual(["a"]);
    expect(api.listOfficesCalls).toBe(1);
    // L'emplacement du bureau fermé redevient libre.
    expect(selectFreeSlots(state).some((slot) => slot.x === 1 && slot.y === 0)).toBe(true);
  });

  it("revient à la vue d'ensemble quand le bureau fermé était ciblé, et garde un autre ciblage", async () => {
    const { session } = setup(two);
    await session.load();
    session.focusOffice("b");
    await session.closeOffice("b");
    expect(session.getState().focusedOfficeId).toBeNull();

    const other = setup({
      offices: [officeFixture({ id: "a" }), officeFixture({ id: "b", slot: { x: 1, y: 0 } })],
    });
    await other.session.load();
    other.session.focusOffice("a");
    await other.session.closeOffice("b");
    expect(other.session.getState().focusedOfficeId).toBe("a");
  });

  it("refuse la fermeture d'un bureau qui a des agents, sans appel", async () => {
    const { api, session } = setup(two);
    await session.load();
    const result = await session.closeOffice("a");
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "office_not_empty" },
    });
    expect(api.closed).toEqual([]);
    expect(session.getState().offices).toHaveLength(2);
  });

  it("relit la liste quand le serveur refuse : un agent est arrivé depuis un autre onglet", async () => {
    const { api, session } = setup(two);
    await session.load();
    api.agents.push(agentFixture({ id: "2", officeId: "b" }));
    const result = await session.closeOffice("b");
    expect(result).toMatchObject({ ok: false, error: { code: "office_not_empty" } });
    expect(session.getState().agentsByOffice["b"]?.map((agent) => agent.id)).toEqual(["2"]);
    expect(session.getState().offices).toHaveLength(2);
  });
});

describe("OrganisationSession — modifier et fermer pendant une lecture (#44)", () => {
  const A = officeFixture({ id: "a", name: "A" });
  const B = officeFixture({ id: "b", name: "B", slot: { x: 1, y: 0 } });
  const renamed = { ...A, name: "Studio" };
  const draft = { name: "C", workingDirectory: "c", seats: 4 };

  const controllable = () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    return { api, session };
  };
  const names = (session: OrganisationSession) =>
    session.getState().offices.map((office) => office.name);
  const ids = (session: OrganisationSession) => session.getState().offices.map((o) => o.id);

  const readyWithAB = async () => {
    const result = controllable();
    const first = result.session.load();
    result.api.settleLoad(0, [A, B]);
    await first;
    return result;
  };

  /** Une relecture silencieuse est en cours (n° 1) : une création « indisponible » l'a lancée. */
  const withSilentReadInFlight = async () => {
    const result = await readyWithAB();
    const creation = result.session.openOffice(draft);
    result.api.failCreation(0, { kind: "unavailable" });
    await vi.waitFor(() => expect(result.api.loadCount).toBe(2));
    return { ...result, creation };
  };

  it("modification pendant un chargement : le chargement parti avant ne réécrit pas l'ancien nom", async () => {
    const { api, session } = await readyWithAB();
    const update = session.updateOffice("a", { name: "Studio" });
    const reload = session.load();
    api.settleUpdate(0, renamed);
    expect((await update).ok).toBe(true);
    api.settleLoad(1, [A, B]);
    await reload;
    expect(session.getState().status).toBe("loading");
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [renamed, B]);
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(names(session)).toEqual(["Studio", "B"]);
  });

  it("modification pendant une relecture silencieuse : l'instantané périmé ne réécrit pas l'ancien nom", async () => {
    const { api, session, creation } = await withSilentReadInFlight();
    const update = session.updateOffice("a", { name: "Studio" });
    api.settleUpdate(0, renamed);
    expect((await update).ok).toBe(true);
    expect(names(session)).toEqual(["Studio", "B"]);
    // L'instantané lu avant la modification arrive : il est ignoré.
    api.settleLoad(1, [A, B]);
    await creation;
    expect(names(session)).toEqual(["Studio", "B"]);
    // Une relecture lancée après la modification fait foi.
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [renamed, B]);
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    expect(names(session)).toEqual(["Studio", "B"]);
    expect(session.getState().status).toBe("ready");
  });

  it("fermeture pendant un chargement : le chargement parti avant ne rouvre pas le bureau", async () => {
    const { api, session } = await readyWithAB();
    const closing = session.closeOffice("b");
    const reload = session.load();
    api.settleClose(0);
    expect((await closing).ok).toBe(true);
    api.settleLoad(1, [A, B]);
    await reload;
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [A]);
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(ids(session)).toEqual(["a"]);
  });

  it("fermeture pendant une relecture silencieuse : le bureau fermé ne réapparaît pas", async () => {
    const { api, session, creation } = await withSilentReadInFlight();
    const closing = session.closeOffice("b");
    api.settleClose(0);
    expect((await closing).ok).toBe(true);
    expect(ids(session)).toEqual(["a"]);
    api.settleLoad(1, [A, B]);
    await creation;
    expect(ids(session)).toEqual(["a"]);
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [A]);
    expect(ids(session)).toEqual(["a"]);
  });

  it("bureau créé pendant une relecture silencieuse : l'instantané périmé ne le fait pas disparaître", async () => {
    const { api, session, creation } = await withSilentReadInFlight();
    const C = officeFixture({ id: "c", name: "C", slot: { x: 0, y: -1 } });
    const second = session.openOffice(draft);
    api.settleCreation(1, C);
    expect((await second).ok).toBe(true);
    api.settleLoad(1, [A, B]);
    await creation;
    expect(ids(session)).toEqual(["a", "b", "c"]);
  });

  it("sans lecture en cours, une écriture réussie ne relit rien (état suffisant)", async () => {
    const { api, session } = await readyWithAB();
    const update = session.updateOffice("a", { name: "Studio" });
    api.settleUpdate(0, renamed);
    await update;
    const closing = session.closeOffice("b");
    api.settleClose(0);
    await closing;
    expect(api.loadCount).toBe(1);
  });
});

describe("OrganisationSession — caméra sur un bureau construit pendant un chargement (#44)", () => {
  const A = officeFixture({ id: "a", name: "A" });
  const C = officeFixture({ id: "c", name: "C", slot: { x: 1, y: 0 } });
  const draft = { name: "C", workingDirectory: "c", seats: 4 };

  const readyWithA = async () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    const first = session.load();
    api.settleLoad(0, [A]);
    await first;
    return { api, session };
  };

  /** Construction réussie pendant que la liste se recharge : `commitWrite` relance un chargement. */
  const builtDuringLoad = async () => {
    const { api, session } = await readyWithA();
    const creation = session.openOffice(draft);
    const reload = session.load();
    api.settleCreation(0, C);
    expect((await creation).ok).toBe(true);
    expect(session.getState().status).toBe("loading");
    return { api, session, reload };
  };

  it("cible le bureau construit quand le chargement relancé le ramène", async () => {
    const { api, session, reload } = await builtDuringLoad();
    session.focusOffice("c");
    expect(session.getState().focusedOfficeId).toBeNull();
    api.settleLoad(1, [A]);
    await reload;
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [A, C]);
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(session.getState().focusedOfficeId).toBe("c");
  });

  it("oublie la demande si le bureau n'apparaît pas après la relecture", async () => {
    const { api, session, reload } = await builtDuringLoad();
    session.focusOffice("c");
    api.settleLoad(1, [A]);
    await reload;
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [A]);
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(session.getState().focusedOfficeId).toBeNull();
    // Oubliée : une relecture qui ramène ensuite ce bureau ne déplace pas la caméra.
    const again = session.load();
    api.settleLoad(3, [A, C]);
    await again;
    expect(session.getState().focusedOfficeId).toBeNull();
  });

  it("une autre cible ou le retour à la vue d'ensemble annule la demande", async () => {
    const { api, session, reload } = await builtDuringLoad();
    session.focusOffice("c");
    session.showFloor();
    api.settleLoad(1, [A]);
    await reload;
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [A, C]);
    await vi.waitFor(() => expect(session.getState().status).toBe("ready"));
    expect(session.getState().focusedOfficeId).toBeNull();
  });

  it("données indisponibles : rien n'est mémorisé", async () => {
    const { api, session, reload } = await builtDuringLoad();
    api.settleLoad(1, [A]);
    await reload;
    api.failLoad(2);
    await vi.waitFor(() => expect(session.getState().status).toBe("unavailable"));
    session.focusOffice("c");
    const retry = session.load();
    api.settleLoad(3, [A, C]);
    await retry;
    expect(session.getState().focusedOfficeId).toBeNull();
  });
});

describe("OrganisationSession — recrutement pendant une relecture silencieuse (#44)", () => {
  const profile = RECRUITMENT_CATALOGUE[0]!;
  const A = officeFixture({ id: "a", name: "A", seats: 3 });
  const draft = { name: "C", workingDirectory: "c", seats: 4 };

  it("l'agent recruté ne disparaît pas quand l'instantané périmé de la relecture arrive", async () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    const first = session.load();
    api.settleLoad(0, [A]);
    await first;
    const hiring = session.hireAgent(profile.id, "a");
    await vi.waitFor(() => expect(api.hireCount).toBe(1));
    // Une création « indisponible » lance une relecture silencieuse (n° 1), partie avant le recrutement.
    const creation = session.openOffice(draft);
    api.failCreation(0, { kind: "unavailable" });
    await vi.waitFor(() => expect(api.loadCount).toBe(2));
    api.settleHire(0, agentFixture({ id: "n1", name: profile.draft.name, officeId: "a" }));
    expect((await hiring).ok).toBe(true);
    expect(session.getState().agentsByOffice["a"]).toHaveLength(1);
    // L'instantané lu avant le recrutement arrive : il ne doit pas effacer l'agent.
    api.settleLoad(1, [A], []);
    await creation;
    expect(session.getState().agentsByOffice["a"]).toHaveLength(1);
    // Une relecture lancée après le recrutement fait foi.
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    api.settleLoad(2, [A], [agentFixture({ id: "n1", name: profile.draft.name, officeId: "a" })]);
    await vi.waitFor(() => expect(session.getState().agentsByOffice["a"]).toHaveLength(1));
  });
});

describe("OrganisationSession — modifier et renvoyer un agent (#52)", () => {
  const A = officeFixture({ id: "a", name: "Studio Web", seats: 3 });
  const B = officeFixture({ id: "b", name: "Data", seats: 3, slot: { x: 1, y: 0 } });
  const ada = agentFixture({ id: "ada", name: "Ada", officeId: "a" });
  const bob = agentFixture({ id: "bob", name: "Bob", officeId: "a" });
  const cleo = agentFixture({ id: "cleo", name: "Cléo", officeId: "b" });
  const world = { offices: [A, B], agents: [ada, bob, cleo] };
  const names = (session: OrganisationSession, officeId: string) =>
    session.getState().agentsByOffice[officeId]?.map((agent) => agent.name);

  const ready = async () => {
    const result = setup(world);
    await result.session.load();
    return result;
  };

  it("modifie un agent sur place (même rang), sans recharger", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    const result = await session.updateAgent("ada", {
      changes: { name: "Rose", appearance: { color: "#3b82f6" } },
    });
    expect(result).toMatchObject({ ok: true, value: { name: "Rose" } });
    expect(names(session, "a")).toEqual(["Rose", "Bob"]);
    expect(session.getState().agentsByOffice["a"]?.[0]?.appearance.color).toBe("#3b82f6");
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("déplace l'agent : il quitte son bureau et rejoint l'autre (après les autres), sans recharger", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    await session.updateAgent("ada", { changes: {}, officeId: "b" });
    expect(names(session, "a")).toEqual(["Bob"]);
    expect(names(session, "b")).toEqual(["Cléo", "Ada"]);
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("refuse hors état prêt, sans appel", async () => {
    const { api, session } = setup(world);
    expect(await session.updateAgent("ada", { changes: { name: "X" } })).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(await session.dismissAgent("ada")).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(api.revised).toEqual([]);
    expect(api.dismissed).toEqual([]);
  });

  it("refuse une saisie invalide sans appel ni relecture", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    const result = await session.updateAgent("ada", { changes: { name: " " } });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid" } });
    expect(api.revised).toEqual([]);
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("agent renvoyé depuis un autre onglet (not_found) : refus rendu, liste relue, l'agent disparaît", async () => {
    const { api, session } = await ready();
    api.agents = api.agents.filter((agent) => agent.id !== "ada");
    const reads = api.listOfficesCalls;
    const result = await session.updateAgent("ada", { changes: { name: "Rose" } });
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", code: "not_found" } });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(names(session, "a")).toEqual(["Bob"]);
    expect(session.getState().status).toBe("ready");
  });

  it("déplacement refusé (agent occupé, bureau plein) : refus rendu, liste relue, rien ne bouge", async () => {
    const { api, session } = await ready();
    api.busyAgentIds.add("ada");
    const reads = api.listOfficesCalls;
    const busy = await session.updateAgent("ada", { changes: {}, officeId: "b" });
    expect(busy).toMatchObject({ ok: false, error: { code: "agent_has_open_tasks" } });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(names(session, "a")).toEqual(["Ada", "Bob"]);

    api.busyAgentIds.clear();
    api.agents.push(agentFixture({ id: "d", name: "D", officeId: "b" }));
    api.agents.push(agentFixture({ id: "e", name: "E", officeId: "b" }));
    const full = await session.updateAgent("ada", { changes: {}, officeId: "b" });
    expect(full).toMatchObject({ ok: false, error: { code: "office_full" } });
    expect(names(session, "b")).toEqual(["Cléo", "D", "E"]);
  });

  it("panne (indisponible) : la modification a pu passer, la liste est relue en silence", async () => {
    const { api, session } = await ready();
    api.reviseFailure = { kind: "unavailable" };
    const reads = api.listOfficesCalls;
    expect(await session.updateAgent("ada", { changes: { name: "X" } })).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(session.getState().status).toBe("ready");
  });

  it("renvoie un agent libre : il quitte l'état, le poste est libéré, sans recharger", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    expect(await session.dismissAgent("ada")).toEqual({ ok: true, value: undefined });
    expect(names(session, "a")).toEqual(["Bob"]);
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("renvoi refusé (tâche en cours) : refus rendu, l'agent reste, liste relue", async () => {
    const { api, session } = await ready();
    api.busyAgentIds.add("ada");
    const reads = api.listOfficesCalls;
    const result = await session.dismissAgent("ada");
    expect(result).toMatchObject({ ok: false, error: { code: "agent_has_open_tasks" } });
    expect(names(session, "a")).toEqual(["Ada", "Bob"]);
    expect(api.listOfficesCalls).toBe(reads + 1);
  });

  it("agent déjà renvoyé ailleurs (not_found) ou panne : la liste est relue", async () => {
    const { api, session } = await ready();
    api.agents = api.agents.filter((agent) => agent.id !== "ada");
    const reads = api.listOfficesCalls;
    expect(await session.dismissAgent("ada")).toMatchObject({ error: { code: "not_found" } });
    expect(names(session, "a")).toEqual(["Bob"]);
    api.dismissFailure = { kind: "unavailable" };
    await session.dismissAgent("bob");
    expect(api.listOfficesCalls).toBe(reads + 2);
  });
});

describe("OrganisationSession — modifier et renvoyer un agent pendant une lecture (#52)", () => {
  const A = officeFixture({ id: "a", name: "A", seats: 3 });
  const ada = agentFixture({ id: "ada", name: "Ada", officeId: "a" });
  const bob = agentFixture({ id: "bob", name: "Bob", officeId: "a" });
  const draft = { name: "C", workingDirectory: "c", seats: 4 };

  const controllable = async () => {
    const api = new ControllableOrganisationApi();
    const session = new OrganisationSession(
      new LoadOrganisation(api),
      new OpenOfficeFromBrowser(api),
      new ChangeOfficeFromBrowser(api),
      new CloseOfficeFromBrowser(api),
      new HireFromCatalogue(api),
      new ReviseAgentFromBrowser(api),
      new DismissAgentFromBrowser(api),
      new TaskCommandsFromBrowser(api),
      new ChangeAgentModelFromBrowser(api),
      new RestrictAgentFromBrowser(api),
      new SetAgentPermissionsFromBrowser(api),
      new AlwaysAllowFromBrowser(api),
      new BreakRoomFromBrowser(api),
      new DuplicateAgentFromBrowser(api),
      new AgentGroupsFromBrowser(api),
    );
    const first = session.load();
    api.settleLoad(0, [A], [ada, bob]);
    await first;
    return { api, session };
  };
  const names = (session: OrganisationSession) =>
    session.getState().agentsByOffice["a"]?.map((agent) => agent.name);

  /** Une relecture silencieuse est en cours (n° 1) : une création « indisponible » l'a lancée. */
  const withSilentReadInFlight = async () => {
    const result = await controllable();
    void result.session.openOffice(draft);
    result.api.failCreation(0, { kind: "unavailable" });
    await vi.waitFor(() => expect(result.api.loadCount).toBe(2));
    return result;
  };

  it("renvoi pendant une relecture silencieuse : l'instantané périmé ne fait pas réapparaître l'agent", async () => {
    const { api, session } = await withSilentReadInFlight();
    const dismissal = session.dismissAgent("ada");
    api.settleDismissal(0);
    expect(await dismissal).toEqual({ ok: true, value: undefined });
    expect(names(session)).toEqual(["Bob"]);
    // La relecture partie avant le renvoi arrive : elle contient encore Ada, elle est ignorée.
    api.settleLoad(1, [A], [ada, bob]);
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    expect(names(session)).toEqual(["Bob"]);
    api.settleLoad(2, [A], [bob]);
    await vi.waitFor(() => expect(names(session)).toEqual(["Bob"]));
  });

  it("modification pendant une relecture silencieuse : l'instantané périmé n'écrase pas le nouveau nom", async () => {
    const { api, session } = await withSilentReadInFlight();
    const update = session.updateAgent("ada", { changes: { name: "Rose" } });
    api.settleRevision(0, { ...ada, name: "Rose" });
    await update;
    expect(names(session)).toEqual(["Rose", "Bob"]);
    api.settleLoad(1, [A], [ada, bob]);
    await vi.waitFor(() => expect(api.loadCount).toBe(3));
    expect(names(session)).toEqual(["Rose", "Bob"]);
    api.settleLoad(2, [A], [{ ...ada, name: "Rose" }, bob]);
    await vi.waitFor(() => expect(names(session)).toEqual(["Rose", "Bob"]));
  });

  it("pendant un rechargement (état « chargement »), la modification est refusée sans appel", async () => {
    const { api, session } = await controllable();
    const reload = session.load();
    const update = session.updateAgent("ada", { changes: { name: "Rose" } });
    expect(await update).toEqual({ ok: false, error: { kind: "not_ready" } });
    expect(api.reviseCount).toBe(0);
    api.settleLoad(1, [A], [ada, bob]);
    await reload;
  });

  it("sans lecture en cours, une écriture réussie ne relit rien", async () => {
    const { api, session } = await controllable();
    const update = session.updateAgent("bob", { changes: { name: "Bobby" } });
    api.settleRevision(0, { ...bob, name: "Bobby" });
    await update;
    expect(api.loadCount).toBe(1);
    expect(names(session)).toEqual(["Ada", "Bobby"]);
  });
});

describe("OrganisationSession.refresh", () => {
  it("relit les données sans repasser par « chargement »", async () => {
    const { api, session } = setup(two);
    await session.load();
    api.offices.push(officeFixture({ id: "c", name: "C", slot: { x: 2, y: 0 } }));
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));
    await session.refresh();
    expect(statuses).toEqual(["ready"]);
    expect(session.getState().offices.map((office) => office.id)).toEqual(["a", "b", "c"]);
  });

  it("laisse l'état tel quel quand la relecture échoue", async () => {
    const { api, session } = setup(two);
    await session.load();
    const before = session.getState();
    api.readFailure = { kind: "unavailable" };
    await session.refresh();
    expect(session.getState()).toBe(before);
  });
});

describe("OrganisationSession — tableau des tâches (#10)", () => {
  const A = officeFixture({ id: "a", name: "Studio Web", seats: 3 });
  const rose = agentFixture({ id: "rose", name: "Rose", officeId: "a" });
  const idea = taskFixture({ id: "t1", officeId: "a", status: "backlog", agentId: null });
  const world = { offices: [A], agents: [rose], tasks: [idea] };
  const taskIds = (session: OrganisationSession) => session.getState().tasks.map((task) => task.id);
  const statusOf = (session: OrganisationSession, id: string) =>
    session.getState().tasks.find((task) => task.id === id)?.status;

  const ready = async () => {
    const result = setup(world);
    await result.session.load();
    return result;
  };

  it("charge les tâches avec les bureaux et les agents", async () => {
    const { session } = await ready();
    expect(session.getState().status).toBe("ready");
    expect(taskIds(session)).toEqual(["t1"]);
  });

  it("refresh relit les tâches (le serveur a changé) sans repasser par « chargement »", async () => {
    const { api, session } = await ready();
    const statuses: string[] = [];
    session.subscribe(() => statuses.push(session.getState().status));
    api.tasks = [taskFixture({ id: "t1", officeId: "a", status: "review", agentId: "rose" })];
    await session.refresh();
    expect(statusOf(session, "t1")).toBe("review");
    expect(statuses).toEqual(["ready"]);
  });

  it("une panne des seules tâches ne dégrade que le tableau : bureaux, agents et scène restent", async () => {
    const { api, session } = setup(world);
    api.taskFailure = { kind: "unavailable" };
    await session.load();
    expect(session.getState()).toMatchObject({
      status: "ready",
      tasksStatus: "unavailable",
      tasks: [],
    });
    expect(session.getState().offices.map((office) => office.id)).toEqual(["a"]);
    expect(session.getState().agentsByOffice["a"]?.map((agent) => agent.id)).toEqual(["rose"]);
  });

  it("recharger après la panne des tâches les rétablit", async () => {
    const { api, session } = setup(world);
    api.taskFailure = { kind: "unavailable" };
    await session.load();
    api.taskFailure = null;
    await session.load();
    expect(session.getState()).toMatchObject({ status: "ready", tasksStatus: "ready" });
    expect(taskIds(session)).toEqual(["t1"]);
  });

  it("une liste tronquée est affichée et signalée", async () => {
    const { api, session } = setup(world);
    api.tasksTruncated = true;
    await session.load();
    expect(session.getState()).toMatchObject({ tasksStatus: "ready", tasksTruncated: true });
    expect(taskIds(session)).toEqual(["t1"]);
  });

  it("refresh pendant une panne des tâches : bureaux et agents à jour, tâches telles quelles, sans erreur", async () => {
    const { api, session } = await ready();
    api.offices.push(officeFixture({ id: "c", name: "C", slot: { x: 2, y: 0 } }));
    api.taskFailure = { kind: "unavailable" };
    await expect(session.refresh()).resolves.toBeUndefined();
    expect(session.getState().offices.map((office) => office.id)).toEqual(["a", "c"]);
    expect(session.getState()).toMatchObject({ status: "ready", tasksStatus: "ready" });
    expect(taskIds(session)).toEqual(["t1"]);
  });

  it("refresh rétablit les tâches une fois la panne passée", async () => {
    const { api, session } = setup(world);
    api.taskFailure = { kind: "unavailable" };
    await session.load();
    api.taskFailure = null;
    await session.refresh();
    expect(session.getState()).toMatchObject({ tasksStatus: "ready" });
    expect(taskIds(session)).toEqual(["t1"]);
  });

  it("tâches indisponibles : les écritures de tâche sont refusées (not_ready), sans appel", async () => {
    const { api, session } = setup(world);
    api.taskFailure = { kind: "unavailable" };
    await session.load();
    api.taskFailure = null;
    expect(await session.createTask({ officeId: "a", title: "T", description: "" })).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(api.tasks).toHaveLength(1);
  });

  it("crée une tâche sans agent : elle arrive dans le Backlog sans recharger", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    const result = await session.createTask({ officeId: "a", title: "Tarifs", description: "" });
    expect(result).toMatchObject({ ok: true, value: { status: "backlog" } });
    expect(session.getState().tasks).toHaveLength(2);
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("confie une tâche : la carte passe À faire, retire l'agent : retour au Backlog", async () => {
    const { session } = await ready();
    await session.assignTask("t1", "rose");
    expect(statusOf(session, "t1")).toBe("todo");
    expect(session.getState().tasks[0]?.agentId).toBe("rose");
    await session.unassignTask("t1");
    expect(statusOf(session, "t1")).toBe("backlog");
  });

  it("modifie, valide et supprime", async () => {
    const { api, session } = await ready();
    await session.updateTask("t1", { title: "Autre titre" });
    expect(session.getState().tasks[0]?.title).toBe("Autre titre");
    api.tasks = [taskFixture({ id: "t1", officeId: "a", status: "review", agentId: "rose" })];
    await session.refresh();
    await session.changeTaskStatus("t1", { action: "approve" });
    expect(statusOf(session, "t1")).toBe("done");
    expect(await session.deleteTask("t1")).toEqual({ ok: true, value: undefined });
    expect(taskIds(session)).toEqual([]);
  });

  it("refuse hors état prêt, sans appel", async () => {
    const { api, session } = setup(world);
    expect(await session.assignTask("t1", "rose")).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(api.tasks[0]?.status).toBe("backlog");
  });

  it("garde l'état et transmet le message quand l'API refuse (transition interdite)", async () => {
    const { session } = await ready();
    const result = await session.changeTaskStatus("t1", { action: "approve" });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "invalid_transition" },
    });
    expect(statusOf(session, "t1")).toBe("backlog");
  });

  it("un refus qui révèle un état périmé relit les tâches (tâche déjà partie en cours)", async () => {
    const { api, session } = await ready();
    // Un autre onglet (ou l'exécution) a fait avancer la tâche : le navigateur ne le sait pas encore.
    api.tasks = [taskFixture({ id: "t1", officeId: "a", status: "in_progress", agentId: "rose" })];
    const result = await session.assignTask("t1", "rose");
    expect(result).toMatchObject({ ok: false, error: { code: "task_in_progress" } });
    expect(statusOf(session, "t1")).toBe("in_progress");
  });

  describe("courses", () => {
    const controllable = async () => {
      const api = new ControllableOrganisationApi();
      const session = new OrganisationSession(
        new LoadOrganisation(api),
        new OpenOfficeFromBrowser(api),
        new ChangeOfficeFromBrowser(api),
        new CloseOfficeFromBrowser(api),
        new HireFromCatalogue(api),
        new ReviseAgentFromBrowser(api),
        new DismissAgentFromBrowser(api),
        new TaskCommandsFromBrowser(api),
        new ChangeAgentModelFromBrowser(api),
        new RestrictAgentFromBrowser(api),
        new SetAgentPermissionsFromBrowser(api),
        new AlwaysAllowFromBrowser(api),
        new BreakRoomFromBrowser(api),
        new DuplicateAgentFromBrowser(api),
        new AgentGroupsFromBrowser(api),
      );
      const first = session.load();
      api.settleLoad(0, [A], [rose], []);
      await first;
      return { api, session };
    };

    it("une relecture périmée n'efface pas la tâche créée après son départ", async () => {
      const { api, session } = await controllable();
      const reading = session.refresh();
      const creating = session.createTask({ officeId: "a", title: "Nouvelle", description: "" });
      await vi.waitFor(() => expect(api.taskCallCount).toBe(1));
      api.settleTaskCall(0, { ...idea, id: "t9", title: "Nouvelle" });
      expect((await creating).ok).toBe(true);
      expect(taskIds(session)).toEqual(["t9"]);
      // L'instantané lu avant la création arrive : il ne doit pas la faire disparaître.
      api.settleLoad(1, [A], [rose], []);
      await reading;
      expect(taskIds(session)).toEqual(["t9"]);
      // La relecture lancée après l'écriture fait foi.
      await vi.waitFor(() => expect(api.loadCount).toBe(3));
      api.settleLoad(2, [A], [rose], [{ ...idea, id: "t9", title: "Nouvelle" }]);
      await vi.waitFor(() => expect(taskIds(session)).toEqual(["t9"]));
    });

    it("une relecture périmée ne ramène pas l'ancien statut d'une tâche confiée", async () => {
      const { api, session } = await controllable();
      const reading = session.refresh();
      const assigning = session.assignTask("t1", "rose");
      await vi.waitFor(() => expect(api.taskCallCount).toBe(1));
      // La tâche n'était pas encore dans l'état : l'écriture ne change rien d'inattendu.
      api.settleTaskCall(0, { ...idea, status: "todo", agentId: "rose" });
      await assigning;
      api.settleLoad(1, [A], [rose], [idea]);
      await reading;
      await vi.waitFor(() => expect(api.loadCount).toBe(3));
      api.settleLoad(2, [A], [rose], [{ ...idea, status: "todo", agentId: "rose" }]);
      await vi.waitFor(() => expect(statusOf(session, "t1")).toBe("todo"));
    });
  });
});

describe("OrganisationSession — modèle Claude d'un agent (#125)", () => {
  const A = officeFixture({ id: "a", name: "Studio Web", seats: 6 });
  const ada = agentFixture({ id: "ada", name: "Ada", officeId: "a", model: "" });
  const bob = agentFixture({ id: "bob", name: "Bob", officeId: "a", model: "sonnet" });
  const world = { offices: [A], agents: [ada, bob] };
  const modelOf = (session: OrganisationSession, id: string) =>
    session.getState().agentsByOffice["a"]?.find((agent) => agent.id === id)?.model;

  const ready = async () => {
    const result = setup(world);
    await result.session.load();
    return result;
  };

  it("changer le modèle remplace l'agent dans l'état, sans relecture", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    const result = await session.changeAgentModel("ada", "opus");
    expect(result.ok && result.value.model).toBe("opus");
    expect(modelOf(session, "ada")).toBe("opus");
    expect(modelOf(session, "bob")).toBe("sonnet");
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("« Par défaut » remet le modèle du compte (chaîne vide)", async () => {
    const { session } = await ready();
    await session.changeAgentModel("bob", "default");
    expect(modelOf(session, "bob")).toBe("");
  });

  it("refuse hors état « prêt », sans appel", async () => {
    const { session } = setup(world);
    expect(await session.changeAgentModel("ada", "opus")).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
  });

  it("agent disparu côté serveur : le refus est rendu et la liste relue", async () => {
    const { api, session } = await ready();
    api.agents = api.agents.filter((agent) => agent.id !== "ada");
    const reads = api.listOfficesCalls;
    expect(await session.changeAgentModel("ada", "opus")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(session.getState().agentsByOffice["a"]?.map((agent) => agent.id)).toEqual(["bob"]);
  });

  it("panne : la liste est relue (le changement a pu passer), l'état n'est pas modifié à tort", async () => {
    const { api, session } = await ready();
    api.reviseFailure = { kind: "unavailable" };
    const reads = api.listOfficesCalls;
    expect(await session.changeAgentModel("ada", "opus")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(modelOf(session, "ada")).toBe("");
  });

  it("le CEO (ceo_locked) : refus rendu tel quel, sans relecture inutile", async () => {
    const { api, session } = await ready();
    api.reviseFailure = { kind: "rejected", code: "ceo_locked", message: "CEO verrouillé." };
    const reads = api.listOfficesCalls;
    expect(await session.changeAgentModel("ada", "opus")).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "ceo_locked" },
    });
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("l'embauche transmet le modèle choisi, sinon le modèle conseillé du profil", async () => {
    const { api, session } = await ready();
    const [first, second, third] = RECRUITMENT_CATALOGUE as readonly [
      (typeof RECRUITMENT_CATALOGUE)[number],
      (typeof RECRUITMENT_CATALOGUE)[number],
      (typeof RECRUITMENT_CATALOGUE)[number],
    ];
    await session.hireAgent(first.id, "a", "haiku");
    expect(api.hired.at(-1)?.model).toBe("haiku");
    await session.hireAgent(second.id, "a", "default");
    expect(api.hired.at(-1)?.model).toBe("");
    await session.hireAgent(third.id, "a");
    expect(api.hired.at(-1)?.model).toBe(modelChoiceToModel(third.recommendedModel));
  });
});

describe("OrganisationSession — restreindre un agent d'avant #69 (#185)", () => {
  const A = officeFixture({ id: "a", name: "Studio Web", seats: 6 });
  const legacy = agentFixture({ id: "old", name: "Ada", officeId: "a" });
  const restricted = agentFixture({
    id: "new",
    name: "Bob",
    officeId: "a",
    requestableTools: [],
  });
  const world = { offices: [A], agents: [legacy, restricted] };
  const find = (session: OrganisationSession, id: string) =>
    session.getState().agentsByOffice["a"]?.find((agent) => agent.id === id);

  const ready = async () => {
    const result = setup(world);
    await result.session.load();
    return result;
  };

  it("remplace l'agent par celui que renvoie l'API, sans relecture", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    const result = await session.restrictAgent("old", ["read", "edit"]);
    expect(result.ok && result.value.requestableTools).toEqual(
      find(session, "old")?.requestableTools,
    );
    expect(find(session, "old")?.requestableTools).toContain("Edit");
    expect(find(session, "old")?.toolApproval).toBe("ask_always");
    expect(find(session, "new")?.requestableTools).toEqual([]);
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("la lecture seule donne auto_read_only", async () => {
    const { session } = await ready();
    await session.restrictAgent("old", ["read"]);
    expect(find(session, "old")).toMatchObject({
      requestableTools: [],
      toolApproval: "auto_read_only",
    });
  });

  it("refuse hors état « prêt », sans appel", async () => {
    const { session } = setup(world);
    expect(await session.restrictAgent("old", ["read"])).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
  });

  it("agent déjà restreint (autre onglet) : refus rendu, liste relue", async () => {
    const { api, session } = await ready();
    const reads = api.listOfficesCalls;
    expect(await session.restrictAgent("new", ["read"])).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_already_restricted" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
  });

  it("agent disparu : refus rendu, liste relue", async () => {
    const { api, session } = await ready();
    api.agents = api.agents.filter((agent) => agent.id !== "old");
    const reads = api.listOfficesCalls;
    expect(await session.restrictAgent("old", ["read"])).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
    expect(find(session, "old")).toBeUndefined();
  });

  it("le CEO : refus ceo_locked, sans relecture inutile", async () => {
    const ceo = agentFixture({ id: "ceo", kind: "ceo", officeId: "a" });
    const { api, session } = setup({ offices: [A], agents: [ceo] });
    await session.load();
    const reads = api.listOfficesCalls;
    expect(await session.restrictAgent("ceo", ["read"])).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "ceo_locked" },
    });
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("capacités inconnues : refus rendu avec le champ, état inchangé", async () => {
    const { session } = await ready();
    const result = await session.restrictAgent("old", ["fly" as never]);
    expect(result).toMatchObject({ ok: false, error: { kind: "rejected", field: "capabilities" } });
    expect(find(session, "old")?.requestableTools).toBeUndefined();
  });
});

describe("OrganisationSession — droits d'un agent restreint", () => {
  const A = officeFixture({ id: "a", name: "Studio Web", seats: 6 });
  const world = {
    offices: [A],
    agents: [
      agentFixture({ id: "old", name: "Ada", officeId: "a" }),
      agentFixture({
        id: "new",
        name: "Bob",
        officeId: "a",
        requestableTools: [],
        allowedTools: ["Read"],
      }),
    ],
  };
  const levels = { read: "auto", edit: "auto", web: "never", commands: "ask" } as const;
  const find = (session: OrganisationSession, id: string) =>
    session.getState().agentsByOffice["a"]?.find((agent) => agent.id === id);

  it("remplace l'agent par celui que renvoie l'API, sans relecture", async () => {
    const { api, session } = setup(world);
    await session.load();
    const reads = api.listOfficesCalls;
    const result = await session.setAgentPermissions("new", levels);
    expect(result.ok).toBe(true);
    expect(find(session, "new")?.allowedTools).toContain("Edit");
    expect(find(session, "new")?.requestableTools).toContain("Bash");
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("refuse hors état « prêt », sans appel", async () => {
    const { session } = setup(world);
    expect(await session.setAgentPermissions("new", levels)).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
  });

  it("agent non restreint (autre onglet) : refus rendu, liste relue", async () => {
    const { api, session } = setup(world);
    await session.load();
    const reads = api.listOfficesCalls;
    expect(await session.setAgentPermissions("old", levels)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_not_restricted" },
    });
    expect(api.listOfficesCalls).toBe(reads + 1);
  });
});

describe("OrganisationSession : droits par connecteur et « Toujours autoriser » (#207)", () => {
  const world = {
    offices: [officeFixture({ id: "a", name: "Studio Web", seats: 6 })],
    agents: [
      agentFixture({ id: "old", name: "Ada", officeId: "a" }),
      agentFixture({
        id: "new",
        name: "Bob",
        officeId: "a",
        requestableTools: [],
        allowedTools: ["Read", "Bash"],
        toolApproval: "ask_always",
      }),
    ],
  };
  const find = (session: OrganisationSession, id: string) =>
    session.getState().agentsByOffice["a"]?.find((agent) => agent.id === id);

  it("« Toujours autoriser » un connecteur : droit pour la tâche, l'agent de l'état est inchangé (#290)", async () => {
    const { api, session } = setup(world);
    await session.load();
    const reads = api.listOfficesCalls;
    const result = await session.alwaysAllow("old", "mcp__atlassian__getJiraIssue");
    expect(result).toMatchObject({
      ok: true,
      value: { grant: { kind: "connector", server: "atlassian" } },
    });
    expect(find(session, "old")).not.toHaveProperty("connectorLevels");
    expect(api.listOfficesCalls).toBe(reads);
  });

  it("« Toujours autoriser » refusé hors état « prêt », sans appel", async () => {
    const { api, session } = setup(world);
    expect(await session.alwaysAllow("old", "mcp__atlassian__x")).toEqual({
      ok: false,
      error: { kind: "not_ready" },
    });
    expect(api.alwaysAllowCalls).toEqual([]);
  });

  it("un refus laisse l'état intact et est rendu avec son code", async () => {
    const { session } = setup(world);
    await session.load();
    const before = find(session, "old");
    expect(await session.alwaysAllow("old", "WebFetch")).toMatchObject({
      ok: false,
      error: { kind: "rejected" },
    });
    expect(find(session, "old")).toBe(before);
  });
});
