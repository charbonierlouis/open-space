import { describe, expect, it } from "vitest";
import { ControllableOrganisationApi } from "./controllable-organisation-api";
import { toolPolicyFor } from "@/features/organisation/domain/tool-policy";
import { FakeOrganisationApi } from "./fake-organisation-api";
import {
  agentFixture,
  deliverableFixture,
  officeFixture,
  taskFixture,
} from "./organisation-fixtures";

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
    tools: [],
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

describe("FakeOrganisationApi : tâches (fidèle à l'API, #10)", () => {
  const office = officeFixture({ id: "o1" });
  const other = officeFixture({ id: "o2", slot: { x: 1, y: 0 } });
  const ada = agentFixture({ id: "ada", officeId: "o1" });
  const bob = agentFixture({ id: "bob", officeId: "o2" });
  const draft = { officeId: "o1", title: "Écrire", description: "d" };
  const setup = (tasks: Parameters<typeof taskFixture>[0][] = []) =>
    new FakeOrganisationApi({
      offices: [office, other],
      agents: [ada, bob],
      tasks: tasks.map((task) => taskFixture(task)),
    });
  const value = <T>(result: { ok: true; value: T } | { ok: false }): T => {
    if (!result.ok) throw new Error("succès attendu");
    return result.value;
  };

  it("liste les tâches sans la tentative", async () => {
    const api = setup([{ id: "t1", officeId: "o1", agentId: "ada" }]);
    const { tasks } = value(await api.listTasks());
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).not.toHaveProperty("attempt");
    api.readFailure = { kind: "unavailable" };
    expect(await api.listTasks()).toEqual({ ok: false, error: { kind: "unavailable" } });
  });

  it("crée une tâche : sans agent dans le backlog, avec un agent à faire", async () => {
    const api = setup();
    expect(value(await api.createTask(draft))).toMatchObject({ status: "backlog", agentId: null });
    expect(value(await api.createTask({ ...draft, agentId: "ada" }))).toMatchObject({
      status: "todo",
      agentId: "ada",
    });
    expect(api.tasks).toHaveLength(2);
    expect(new Set(api.tasks.map((task) => task.id)).size).toBe(2);
  });

  it("refuse un bureau ou un agent inconnu, un agent d'un autre bureau, un titre vide", async () => {
    const api = setup();
    expect(await api.createTask({ ...draft, officeId: "zzz" })).toMatchObject({
      error: { code: "unknown_reference", field: "officeId" },
    });
    expect(await api.createTask({ ...draft, agentId: "zzz" })).toMatchObject({
      error: { code: "unknown_reference", field: "agentId" },
    });
    expect(await api.createTask({ ...draft, agentId: "bob" })).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
    expect(await api.createTask({ ...draft, title: " " })).toMatchObject({
      error: { code: "invalid", field: "title" },
    });
    expect(api.tasks).toEqual([]);
  });

  it("affecte une tâche du backlog (à faire) puis la désaffecte (backlog)", async () => {
    const api = setup([{ id: "t1", officeId: "o1", status: "backlog", agentId: null }]);
    expect(value(await api.assignTask("t1", "ada"))).toMatchObject({
      status: "todo",
      agentId: "ada",
    });
    expect(value(await api.unassignTask("t1"))).toMatchObject({ status: "backlog", agentId: null });
  });

  it("refuse d'affecter à un agent d'un autre bureau ou inconnu, de retirer l'agent d'une tâche en cours", async () => {
    const api = setup([
      { id: "t1", officeId: "o1", status: "backlog", agentId: null },
      { id: "t2", officeId: "o1", status: "in_progress", agentId: "ada" },
    ]);
    expect(await api.assignTask("t1", "bob")).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
    expect(await api.assignTask("t1", "zzz")).toMatchObject({
      error: { code: "unknown_reference" },
    });
    expect(await api.unassignTask("t2")).toMatchObject({ error: { code: "task_in_progress" } });
    expect(await api.assignTask("absent", "ada")).toMatchObject({ error: { code: "not_found" } });
  });

  it("modifie titre et description, refuse une tâche inconnue ou non modifiable", async () => {
    const api = setup([
      { id: "t1", officeId: "o1", status: "backlog", agentId: null },
      { id: "t2", officeId: "o1", status: "review", agentId: "ada" },
    ]);
    expect(value(await api.updateTask("t1", { title: "Neuf" }))).toMatchObject({ title: "Neuf" });
    expect(await api.updateTask("t2", { title: "x" })).toMatchObject({
      error: { code: "task_not_editable" },
    });
    expect(await api.updateTask("absent", { title: "x" })).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("applique les transitions : validation, retour de relecture, interdits sur le backlog", async () => {
    const api = setup([
      { id: "t1", officeId: "o1", status: "review", agentId: "ada", result: "r" },
      { id: "t2", officeId: "o1", status: "review", agentId: "ada", result: "r" },
      { id: "t3", officeId: "o1", status: "backlog", agentId: null },
    ]);
    expect(value(await api.changeTaskStatus("t1", { action: "approve" }))).toMatchObject({
      status: "done",
    });
    expect(
      value(await api.changeTaskStatus("t2", { action: "rework", feedback: "Plus court." })),
    ).toMatchObject({ status: "todo", feedback: "Plus court.", result: "r", reviewedResult: "r" });
    expect(await api.changeTaskStatus("t3", { action: "approve" })).toMatchObject({
      error: { code: "invalid_transition", message: expect.stringMatching(/backlog/i) },
    });
    expect(await api.changeTaskStatus("absent", { action: "approve" })).toMatchObject({
      error: { code: "not_found" },
    });
  });

  it("supprime une tâche, refuse une tâche en cours ou inconnue", async () => {
    const api = setup([
      { id: "t1", officeId: "o1", status: "backlog", agentId: null },
      { id: "t2", officeId: "o1", status: "in_progress", agentId: "ada" },
    ]);
    expect(await api.deleteTask("t1")).toEqual({ ok: true, value: undefined });
    expect(api.tasks.map((task) => task.id)).toEqual(["t2"]);
    expect(await api.deleteTask("t2")).toMatchObject({ error: { code: "task_in_progress" } });
    expect(await api.deleteTask("absent")).toMatchObject({ error: { code: "not_found" } });
  });

  it("panne injectée : la modification n'est pas appliquée", async () => {
    const api = setup([{ id: "t1", officeId: "o1", status: "backlog", agentId: null }]);
    api.taskFailure = { kind: "unavailable" };
    expect(await api.assignTask("t1", "ada")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    expect(await api.createTask(draft)).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await api.deleteTask("t1")).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(api.tasks).toHaveLength(1);
    expect(api.tasks[0]).toMatchObject({ status: "backlog" });
  });
});

describe("ControllableOrganisationApi : tâches (#10)", () => {
  it("chaque appel de tâche reste en attente jusqu'à ce que le test le résolve", async () => {
    const api = new ControllableOrganisationApi();
    const task = { ...taskFixture(), status: "backlog" as const, agentId: null };
    const { attempt: _attempt, ...view } = task;
    void _attempt;
    const creation = api.createTask({ officeId: "o1", title: "T", description: "" });
    const assignment = api.assignTask("t", "a");
    const unassignment = api.unassignTask("t");
    const update = api.updateTask("t", { title: "x" });
    const change = api.changeTaskStatus("t", { action: "approve" });
    const deletion = api.deleteTask("t");
    expect(api.taskCallCount).toBe(6);
    api.settleTaskCall(0, view);
    api.settleTaskCall(1, view);
    api.failTaskCall(2, { kind: "unavailable" });
    api.settleTaskCall(3, view);
    api.settleTaskCall(4, view);
    api.settleTaskCall(5, undefined);
    expect(await creation).toEqual({ ok: true, value: view });
    expect(await assignment).toEqual({ ok: true, value: view });
    expect(await unassignment).toEqual({ ok: false, error: { kind: "unavailable" } });
    expect(await update).toEqual({ ok: true, value: view });
    expect(await change).toEqual({ ok: true, value: view });
    expect(await deletion).toEqual({ ok: true, value: undefined });
    expect(api.taskRequests.map((request) => request.method)).toEqual([
      "createTask",
      "assignTask",
      "unassignTask",
      "updateTask",
      "changeTaskStatus",
      "deleteTask",
    ]);
  });
});

describe("FakeOrganisationApi : répartition par le CEO (#88)", () => {
  const ceoOffice = officeFixture({ id: "ceo-office", kind: "ceo", slot: { x: 1, y: 0 } });
  const ceo = agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" });
  const world = () =>
    new FakeOrganisationApi({
      offices: [ceoOffice, officeFixture({ id: "web", name: "Web" })],
      agents: [ceo, agentFixture({ id: "camille", officeId: "web" })],
      tasks: [taskFixture({ id: "t", officeId: "ceo-office", agentId: "ceo", status: "todo" })],
    });

  it("liste l'équipe sans le CEO", async () => {
    const result = await world().listCeoTeam();
    expect(result).toMatchObject({ ok: true, value: [{ agentId: "camille", officeName: "Web" }] });
  });

  it("confie la tâche (bureau de l'agent, trace) et refuse un second choix", async () => {
    const api = world();
    const decision = { agentId: "camille", reason: "Front." };
    expect(await api.assignTaskFromCeo("t", decision)).toMatchObject({
      ok: true,
      value: { officeId: "web", agentId: "camille", ceoDecision: { reason: "Front." } },
    });
    expect(await api.assignTaskFromCeo("t", decision)).toMatchObject({ ok: true });
    expect(await api.assignTaskFromCeo("absent", decision)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("le faux contrôlable enregistre l'appel", async () => {
    const api = new ControllableOrganisationApi();
    void api.assignTaskFromCeo("t", { agentId: "a", reason: "r" });
    expect(api.taskCallCount).toBe(1);
  });
});

describe("FakeOrganisationApi.listDeliverables (#124)", () => {
  const deliverable = (id: string, override = {}) => ({
    ...deliverableFixture({ id, createdAt: Number(id.slice(1)) }),
    ...override,
  });

  it("filtre comme l'API (bureau, agent, tâche, type, texte), du plus récent au plus ancien", async () => {
    const api = new FakeOrganisationApi();
    api.deliverables = [
      deliverable("d1", { title: "Plan" }),
      deliverable("d2", { kind: "html", path: "m.html", title: "Maquette", officeId: "office-2" }),
      deliverable("d3", { taskId: "task-2", agentId: "agent-2" }),
    ];
    const ids = async (filters: Parameters<typeof api.listDeliverables>[0]) => {
      const result = await api.listDeliverables(filters);
      return result.ok ? result.value.deliverables.map((d) => d.id) : null;
    };
    expect(await ids({})).toEqual(["d3", "d2", "d1"]);
    expect(await ids({ kind: "html" })).toEqual(["d2"]);
    expect(await ids({ officeId: "office-2" })).toEqual(["d2"]);
    expect(await ids({ taskId: "task-2" })).toEqual(["d3"]);
    expect(await ids({ agentId: "agent-2" })).toEqual(["d3"]);
    expect(await ids({ q: "MAQUETTE" })).toEqual(["d2"]);
    expect(await ids({ limit: 2, offset: 1 })).toEqual(["d2", "d1"]);
  });

  it("une panne de lecture est rapportée", async () => {
    const api = new FakeOrganisationApi();
    api.readFailure = { kind: "unavailable" };
    expect(await api.listDeliverables({})).toEqual({ ok: false, error: { kind: "unavailable" } });
  });
});

describe("FakeOrganisationApi.hireAgent (fidèle à l'API, #187)", () => {
  const request = { profileId: "frontend-developer", model: "", officeId: "o1" };
  const setup = () => new FakeOrganisationApi({ offices: [officeFixture({ id: "o1", seats: 3 })] });

  it("résout le profil comme le serveur : un profil inconnu est refusé, aucun agent créé", async () => {
    const api = setup();
    expect(await api.hireAgent({ ...request, profileId: "inconnu" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "unknown_reference", field: "profileId" },
    });
    expect(api.agents).toEqual([]);
  });

  it("construit la fiche du profil : agent restreint par ses capacités, rattaché à son profil", async () => {
    const api = setup();
    expect(await api.hireAgent(request)).toMatchObject({
      ok: true,
      value: { profileId: "frontend-developer", ...toolPolicyFor(["read", "edit", "commands"]) },
    });
  });

  it("refuse un profil déjà embauché (profile_already_hired), sans créer de second agent", async () => {
    const api = setup();
    await api.hireAgent(request);
    expect(await api.hireAgent(request)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "profile_already_hired" },
    });
    expect(api.agents).toHaveLength(1);
  });
});

describe("FakeOrganisationApi.restrictAgent (fidèle à l'API, #185)", () => {
  it("restreint un agent non restreint, refuse le deuxième appel et l'agent inconnu", async () => {
    const api = new FakeOrganisationApi({ agents: [agentFixture({ id: "ada" })] });
    const first = await api.restrictAgent("ada", ["read"]);
    expect(first).toMatchObject({ ok: true, value: { requestableTools: [] } });
    expect(api.agents[0]).toMatchObject({ requestableTools: [], toolApproval: "auto_read_only" });
    expect(await api.restrictAgent("ada", ["read"])).toMatchObject({
      ok: false,
      error: { code: "agent_already_restricted" },
    });
    expect(await api.restrictAgent("absent", ["read"])).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("FakeOrganisationApi.setAgentPermissions (fidèle à l'API)", () => {
  const levels = { read: "auto", edit: "auto", web: "never", commands: "ask" } as const;

  it("règle un agent restreint, refuse un agent non restreint et inconnu", async () => {
    const api = new FakeOrganisationApi({
      agents: [
        agentFixture({ id: "ada", requestableTools: [], allowedTools: ["Read"] }),
        agentFixture({ id: "old" }),
      ],
    });
    expect(await api.setAgentPermissions("ada", levels)).toMatchObject({
      ok: true,
      value: { toolApproval: "ask_always" },
    });
    expect(api.agents[0]?.allowedTools).toContain("Edit");
    expect(await api.setAgentPermissions("old", levels)).toMatchObject({
      ok: false,
      error: { code: "agent_not_restricted" },
    });
    expect(await api.setAgentPermissions("absent", levels)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });
});

describe("FakeOrganisationApi.duplicateAgent (fidèle à l'API, #444)", () => {
  const make = () =>
    new FakeOrganisationApi({
      offices: [officeFixture({ id: "a", seats: 2 })],
      agents: [
        agentFixture({
          id: "src",
          officeId: "a",
          name: "Rose",
          profileId: "reviewer",
          requestableTools: ["Bash"],
        }),
      ],
    });
  const request = { officeId: "a", name: "Alice", color: "#3b82f6" };

  it("copie la source, puis refuse nom pris, bureau plein, source et bureau inconnus", async () => {
    const api = make();
    expect(await api.duplicateAgent("src", { ...request, name: "rose" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "agent_name_taken" },
    });
    expect(await api.duplicateAgent("parti", request)).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "not_found" },
    });
    expect(await api.duplicateAgent("src", { ...request, officeId: "zzz" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "unknown_reference" },
    });
    expect(await api.duplicateAgent("src", request)).toMatchObject({
      ok: true,
      value: { name: "Alice", profileId: null, officeId: "a" },
    });
    expect(await api.duplicateAgent("src", { ...request, name: "Bilal" })).toMatchObject({
      ok: false,
      error: { kind: "rejected", code: "office_full" },
    });
    expect(api.agents).toHaveLength(2);
  });
});
