import { describe, expect, it } from "vitest";
import { ControllableOrganisationApi } from "./controllable-organisation-api";
import { FakeOrganisationApi } from "./fake-organisation-api";
import { agentFixture, officeFixture } from "./organisation-fixtures";

describe("FakeOrganisationApi.createOffice (fidèle à l'API)", () => {
  it("refuse une ambiance inconnue (rejected, champ ambiance)", async () => {
    const api = new FakeOrganisationApi();
    const result = await api.createOffice({
      name: "Studio",
      workingDirectory: "apps/web",
      seats: 4,
      ambiance: "marbre",
    });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: "rejected", field: "ambiance" },
    });
    expect(api.offices).toEqual([]);
  });
});

describe("FakeOrganisationApi.createOffice : champ des refus", () => {
  const draft = { name: "Studio", workingDirectory: "apps/web", seats: 4 };

  it("ne renseigne `field` que pour les erreurs invalid", async () => {
    const api = new FakeOrganisationApi({ offices: [officeFixture()] });
    const taken = await api.createOffice({ ...draft, slot: { x: 0, y: 0 } });
    expect(taken).toMatchObject({ ok: false, error: { code: "slot_taken" } });
    expect(!taken.ok && "field" in taken.error).toBe(false);
    const far = await api.createOffice({ ...draft, slot: { x: 5, y: 0 } });
    expect(far).toMatchObject({ ok: false, error: { code: "slot_not_adjacent" } });
    expect(!far.ok && "field" in far.error).toBe(false);
  });
});

describe("FakeOrganisationApi.reviseAgent / dismissAgent (fidèles à l'API, #52)", () => {
  const a = officeFixture({ id: "a", name: "A", seats: 3 });
  const b = officeFixture({ id: "b", name: "B", seats: 3, slot: { x: 1, y: 0 } });
  const ada = agentFixture({ id: "ada", officeId: "a" });

  it("modifie la configuration et déplace l'agent en une fois", async () => {
    const api = new FakeOrganisationApi({ offices: [a, b], agents: [ada] });
    const result = await api.reviseAgent("ada", { changes: { name: "Rose" }, officeId: "b" });
    expect(result).toMatchObject({ ok: true, value: { name: "Rose", officeId: "b" } });
    expect(api.agents[0]).toMatchObject({ name: "Rose", officeId: "b" });
  });

  it("refuse un agent inconnu (not_found), un bureau inconnu, un bureau plein, un agent occupé", async () => {
    const full = [1, 2, 3].map((n) => agentFixture({ id: `f${n}`, officeId: "b" }));
    const api = new FakeOrganisationApi({ offices: [a, b], agents: [ada, ...full] });
    expect(await api.reviseAgent("x", { changes: { name: "Z" } })).toMatchObject({
      error: { code: "not_found" },
    });
    expect(await api.reviseAgent("ada", { changes: {}, officeId: "zzz" })).toMatchObject({
      error: { code: "unknown_reference" },
    });
    expect(await api.reviseAgent("ada", { changes: {}, officeId: "b" })).toMatchObject({
      error: { code: "office_full" },
    });
    api.busyAgentIds.add("ada");
    expect(await api.reviseAgent("ada", { changes: {}, officeId: "b" })).toMatchObject({
      error: { code: "agent_has_open_tasks" },
    });
    expect(api.agents[0]).toMatchObject({ officeId: "a" });
  });

  it("un agent occupé garde sa configuration modifiable sans déplacement", async () => {
    const api = new FakeOrganisationApi({ offices: [a], agents: [ada] });
    api.busyAgentIds.add("ada");
    expect(await api.reviseAgent("ada", { changes: { name: "Rose" } })).toMatchObject({
      ok: true,
      value: { name: "Rose" },
    });
  });

  it("renvoie un agent libre, refuse un agent occupé ou inconnu", async () => {
    const api = new FakeOrganisationApi({ offices: [a], agents: [ada] });
    api.busyAgentIds.add("ada");
    expect(await api.dismissAgent("ada")).toMatchObject({
      error: { code: "agent_has_open_tasks" },
    });
    api.busyAgentIds.clear();
    expect(await api.dismissAgent("ada")).toEqual({ ok: true, value: undefined });
    expect(api.agents).toEqual([]);
    expect(await api.dismissAgent("ada")).toMatchObject({ error: { code: "not_found" } });
  });
});

describe("FakeOrganisationApi : relais, réservation et réconciliation (#56)", () => {
  const assignment = (taskId: string) => ({
    taskId,
    attemptId: `att-${taskId}`,
    agent: {
      id: "a1",
      name: "Ada",
      systemPrompt: "",
      allowedTools: [],
      toolApproval: "ask_always" as const,
      model: "",
    },
    workingDirectory: "d",
    prompt: taskId,
  });
  const started = { type: "started", taskId: "t1", agentId: "a1", attemptId: "att" } as const;

  it("enregistre les événements relayés et répond « applied » par défaut", async () => {
    const api = new FakeOrganisationApi();
    expect(await api.relayLifecycleEvent(started)).toEqual({
      ok: true,
      value: { outcome: "applied" },
    });
    expect(api.relayed).toEqual([started]);
  });

  it("peut échouer à relayer (relayFailure)", async () => {
    const api = new FakeOrganisationApi();
    api.relayFailure = { kind: "unavailable" };
    expect(await api.relayLifecycleEvent(started)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    expect(api.relayed).toEqual([started]);
  });

  it("claimTasks sert les affectations préparées dans la limite de la capacité, une seule fois", async () => {
    const api = new FakeOrganisationApi();
    api.assignable = [assignment("t1"), assignment("t2"), assignment("t3")];
    expect(await api.claimTasks(2)).toEqual({
      ok: true,
      value: [assignment("t1"), assignment("t2")],
    });
    expect(await api.claimTasks(5)).toEqual({ ok: true, value: [assignment("t3")] });
    expect(await api.claimTasks(5)).toEqual({ ok: true, value: [] });
    expect(api.claimRequests).toEqual([2, 5, 5]);
  });

  it("claimTasks peut échouer (claimFailure) sans consommer les affectations", async () => {
    const api = new FakeOrganisationApi();
    api.assignable = [assignment("t1")];
    api.claimFailure = { kind: "unavailable" };
    expect((await api.claimTasks(1)).ok).toBe(false);
    expect(api.assignable).toHaveLength(1);
  });

  it("reconcile enregistre la liste vivante et renvoie les tâches perdues préparées", async () => {
    const api = new FakeOrganisationApi();
    api.lostTaskIds = ["t9"];
    const alive = [{ taskId: "t1", attemptId: "att" }];
    expect(await api.reconcile(alive)).toEqual({ ok: true, value: { lost: ["t9"] } });
    expect(api.reconciled).toEqual([alive]);
    api.reconcileFailure = { kind: "unavailable" };
    expect((await api.reconcile([])).ok).toBe(false);
  });
});

describe("ControllableOrganisationApi : relais, réservation et réconciliation (#56)", () => {
  it("garde chaque appel en attente jusqu'à ce que le test le résolve", async () => {
    const api = new ControllableOrganisationApi();
    const relay = api.relayLifecycleEvent({
      type: "started",
      taskId: "t1",
      agentId: "a1",
      attemptId: "att",
    });
    const claim = api.claimTasks(2);
    const reconcile = api.reconcile([{ taskId: "t1", attemptId: "att" }]);
    expect([api.relayCount, api.claimCount, api.reconcileCount]).toEqual([1, 1, 1]);
    expect(api.claimRequests).toEqual([2]);
    api.settleRelay(0, "ignored");
    api.settleClaim(0, []);
    api.settleReconcile(0, ["t1"]);
    expect(await relay).toEqual({ ok: true, value: { outcome: "ignored" } });
    expect(await claim).toEqual({ ok: true, value: [] });
    expect(await reconcile).toEqual({ ok: true, value: { lost: ["t1"] } });
  });

  it("peut faire échouer chaque appel", async () => {
    const api = new ControllableOrganisationApi();
    const relay = api.relayLifecycleEvent({
      type: "started",
      taskId: "t1",
      agentId: "a1",
      attemptId: "att",
    });
    const claim = api.claimTasks(1);
    const reconcile = api.reconcile([]);
    api.failRelay(0, { kind: "unavailable" });
    api.failClaim(0, { kind: "unavailable" });
    api.failReconcile(0, { kind: "unavailable" });
    expect((await relay).ok).toBe(false);
    expect((await claim).ok).toBe(false);
    expect((await reconcile).ok).toBe(false);
  });
});
