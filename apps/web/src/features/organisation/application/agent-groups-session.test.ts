import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import { createTestSession } from "../../../testing/organisation-session";
import { LoadOrganisation } from "./load-organisation";

// Groupes d'agents dans l'état du navigateur (#414) et tâche confiée à un groupe (#416).
const world = () => {
  const api = new FakeOrganisationApi({
    offices: [
      officeFixture({ id: "a", name: "Studio" }),
      officeFixture({ id: "b", name: "Labo", slot: { x: 1, y: 0 } }),
    ],
    agents: [
      agentFixture({ id: "ada", name: "Ada", officeId: "a" }),
      agentFixture({ id: "bob", name: "Bob", officeId: "a" }),
      agentFixture({ id: "eve", name: "Eve", officeId: "b" }),
    ],
    groups: [
      agentGroupFixture({ id: "g1", officeId: "a", name: "Devs", memberIds: ["bob", "ada"] }),
    ],
    tasks: [
      taskFixture({ id: "t1", officeId: "a", status: "backlog", agentId: null }),
      taskFixture({ id: "t2", officeId: "a", status: "done", agentId: "ada", groupId: "g1" }),
    ],
  });
  return { api, session: createTestSession(api) };
};

const loaded = async () => {
  const opened = world();
  await opened.session.load();
  return opened;
};

describe("groupes d'agents dans la session", () => {
  it("les groupes sont chargés avec les bureaux et relus après rechargement", async () => {
    const { api, session } = await loaded();
    expect(session.getState()).toMatchObject({
      groupsStatus: "ready",
      groups: [{ id: "g1", memberIds: ["bob", "ada"] }],
    });
    const created = await session.createAgentGroup("a", { name: " Tests ", memberIds: ["ada"] });
    expect(created).toMatchObject({ ok: true, value: { name: "Tests", memberIds: ["ada"] } });
    expect(session.getState().groups.map((group) => group.name)).toEqual(["Devs", "Tests"]);

    const reloaded = createTestSession(api);
    await reloaded.load();
    expect(reloaded.getState().groups).toEqual(session.getState().groups);
  });

  it("une panne des seuls groupes laisse bureaux et tâches ; une relecture garde les derniers connus", async () => {
    const { api, session } = world();
    api.groupFailure = { kind: "unavailable" };
    expect(await new LoadOrganisation(api).execute()).toMatchObject({
      ok: true,
      value: { groups: { status: "unavailable" } },
    });
    await session.load();
    expect(session.getState()).toMatchObject({
      status: "ready",
      tasksStatus: "ready",
      groupsStatus: "unavailable",
      groups: [],
    });
    api.groupFailure = null;
    await session.load();
    api.groupFailure = { kind: "unavailable" };
    await session.refresh();
    expect(session.getState()).toMatchObject({ groupsStatus: "ready", groups: [{ id: "g1" }] });
  });

  it("renomme et change les membres : le groupe à jour remplace l'ancien", async () => {
    const { session } = await loaded();
    const revised = await session.updateAgentGroup("g1", { name: "Dev", memberIds: ["ada"] });
    expect(revised.ok).toBe(true);
    expect(session.getState().groups).toMatchObject([
      { id: "g1", name: "Dev", memberIds: ["ada"] },
    ]);
  });

  it("supprime : le groupe et sa mention sur les tâches terminées disparaissent", async () => {
    const { session } = await loaded();
    expect(await session.deleteAgentGroup("g1")).toEqual({ ok: true, value: undefined });
    expect(session.getState().groups).toEqual([]);
    expect(session.getState().tasks.find((task) => task.id === "t2")?.groupId).toBeNull();
  });

  it("nom vide refusé sans appel ; nom pris et tâches en attente : message du serveur", async () => {
    const { api, session } = await loaded();
    expect(await session.createAgentGroup("a", { name: "  ", memberIds: [] })).toMatchObject({
      error: { kind: "invalid", field: "name", message: "Donnez un nom au groupe." },
    });
    expect(await session.updateAgentGroup("g1", { name: "" })).toMatchObject({
      error: { kind: "invalid", field: "name" },
    });
    expect(api.groupWrites).toBe(0);
    expect(await session.createAgentGroup("a", { name: "devs", memberIds: [] })).toMatchObject({
      error: { kind: "rejected", code: "group_name_taken" },
    });
    await session.assignTaskToGroup("t1", "g1");
    expect(await session.deleteAgentGroup("g1")).toMatchObject({
      error: { kind: "rejected", code: "group_has_open_tasks" },
    });
    expect(session.getState().groups).toHaveLength(1);
  });

  it("hors état prêt : not_ready, sans appel", async () => {
    const { api, session } = world();
    const refused = { ok: false, error: { kind: "not_ready" } };
    expect(await session.createAgentGroup("a", { name: "X", memberIds: [] })).toEqual(refused);
    expect(await session.updateAgentGroup("g1", { name: "X" })).toEqual(refused);
    expect(await session.deleteAgentGroup("g1")).toEqual(refused);
    expect(api.groupWrites).toBe(0);
  });

  it("groupe supprimé ailleurs, ou panne : l'état est relu", async () => {
    const { api, session } = await loaded();
    api.groups = [];
    expect(await session.updateAgentGroup("g1", { name: "X" })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(session.getState().groups).toEqual([]);
    api.groups = [agentGroupFixture({ id: "g9", officeId: "a" })];
    api.groupWriteFailure = { kind: "unavailable" };
    await session.deleteAgentGroup("g9");
    expect(session.getState().groups.map((group) => group.id)).toEqual(["g9"]);
  });

  it("agent déplacé ou renvoyé : il quitte ses groupes ; modifié sur place : il y reste", async () => {
    const { session } = await loaded();
    const members = () => session.getState().groups[0]?.memberIds;
    await session.updateAgent("ada", { changes: { role: "Testeuse" } });
    expect(members()).toEqual(["bob", "ada"]);
    await session.updateAgent("ada", { changes: {}, officeId: "b" });
    expect(members()).toEqual(["bob"]);
    await session.dismissAgent("bob");
    expect(members()).toEqual([]);
  });

  it("bureau fermé : ses groupes partent avec lui", async () => {
    const { api, session } = await loaded();
    api.agents = [];
    await session.refresh();
    expect((await session.closeOffice("a")).ok).toBe(true);
    expect(session.getState().groups).toEqual([]);
  });
});

describe("tâche confiée à un groupe depuis le navigateur", () => {
  it("à la création puis par « Confier à », et de nouveau à un agent", async () => {
    const { session } = await loaded();
    const created = await session.createTask({
      title: "T",
      description: "",
      officeId: "a",
      groupId: "g1",
    });
    expect(created).toMatchObject({ value: { status: "todo", agentId: null, groupId: "g1" } });
    expect(await session.assignTaskToGroup("t1", "g1")).toMatchObject({
      value: { status: "todo", agentId: null, groupId: "g1" },
    });
    expect(await session.assignTask("t1", "ada")).toMatchObject({
      value: { agentId: "ada", groupId: null },
    });
  });

  it("groupe vidé entre-temps : refus affichable et état relu", async () => {
    const { api, session } = await loaded();
    api.groups = [agentGroupFixture({ id: "g1", officeId: "a", memberIds: [] })];
    expect(await session.assignTaskToGroup("t1", "g1")).toMatchObject({
      error: { kind: "rejected", field: "groupId" },
    });
    expect(session.getState().groups[0]?.memberIds).toEqual([]);
  });
});
