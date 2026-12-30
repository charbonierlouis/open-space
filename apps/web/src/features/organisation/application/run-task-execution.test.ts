import { beforeEach, describe, expect, it, vi } from "vitest";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ServerBackedOrganisationApi } from "../../../testing/server-backed-organisation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { FakeTaskExecutionLink } from "../../../testing/fake-task-execution-link";
import { flush } from "../../../testing/flush";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import {
  agentFixture,
  assignmentFixture,
  completedFixture,
  failedFixture,
  officeFixture,
  startedFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { DispatchTasks } from "./dispatch-tasks";
import { ReconcileTaskExecution } from "./reconcile-task-execution";
import { RelayTaskLifecycle } from "./relay-task-lifecycle";
import { ResumeTaskExecution } from "./resume-task-execution";
import { RunTaskExecution } from "./run-task-execution";
import { SerialQueue } from "./serial-queue";
import { StartWorkflowRun } from "./start-workflow-run";
import { DISPATCH_LEASE_MS } from "../domain/task";
import {
  MAX_DISPATCH_CAPACITY,
  MAX_UNANSWERED_LAUNCHES,
  UNANSWERED_LAUNCH_MESSAGE,
  type SnapshotNotice,
} from "./task-execution";

const snapshot = (over: Partial<SnapshotNotice> = {}): SnapshotNotice => ({
  type: "snapshot",
  capacity: 2,
  running: [],
  finished: [],
  ...over,
});

function tab(api: FakeOrganisationApi) {
  const link = new FakeTaskExecutionLink();
  const scheduler = new ManualScheduler();
  const queue = new SerialQueue();
  let reloads = 0;
  const reload = async () => void (reloads += 1);
  const relay = new RelayTaskLifecycle(api, reload, queue, scheduler);
  const dispatch = new DispatchTasks(api, link, scheduler, queue);
  const run = new RunTaskExecution(
    link,
    relay,
    new ReconcileTaskExecution(api, reload, relay),
    dispatch,
    queue,
    new ResumeTaskExecution(api, link, relay, queue, reload, () => dispatch.announcedCapacity()),
  );
  const stop = run.start();
  /** Fait passer `ms` de temps virtuel par pas d'une seconde (les rejeux s'enchaînent entre deux pas). */
  const tick = async (ms: number) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1_000) {
      scheduler.advance(1_000);
      await flush();
    }
  };
  return { link, scheduler, run, stop, tick, reloads: () => reloads };
}

describe("RunTaskExecution", () => {
  let api: FakeOrganisationApi;

  beforeEach(() => {
    api = new FakeOrganisationApi();
  });

  it("à la réception du snapshot : réconcilie, recharge puis répartit avec la capacité annoncée", async () => {
    const t = tab(api);
    api.assignable = [assignmentFixture("t1")];
    t.link.emit(snapshot({ capacity: 2 }));
    await flush();
    expect(api.reconciled).toEqual([[]]);
    expect(t.reloads()).toBe(1);
    expect(api.claimRequests).toEqual([2]);
    expect(t.link.launched.map((a) => a.taskId)).toEqual(["t1"]);
  });

  it("ne répartit pas avant le snapshot, même sur demande", async () => {
    const t = tab(api);
    api.assignable = [assignmentFixture("t1")];
    await t.run.requestDispatch();
    expect(api.claimRequests).toEqual([]);
  });

  it("ne répartit pas pendant que la réconciliation est en cours", async () => {
    const t = tab(api);
    let release!: () => void;
    const original = api.reconcile.bind(api);
    api.reconcile = async (alive) => {
      await new Promise<void>((resolve) => (release = resolve));
      return original(alive);
    };
    t.link.emit(snapshot());
    await flush();
    await t.run.requestDispatch();
    expect(api.claimRequests).toEqual([]);
    release();
    await flush();
    expect(api.claimRequests).toEqual([2]);
  });

  it("relaie started, completed, failed et rejected au serveur", async () => {
    const t = tab(api);
    t.link.emit(snapshot());
    await flush();
    const rejected = {
      type: "rejected",
      taskId: "t4",
      agentId: "agent-1",
      attemptId: "attempt-t4",
      reason: "agent_busy",
      message: "occupé",
    } as const;
    t.link.emit(startedFixture("t1"));
    t.link.emit(completedFixture("t1"));
    t.link.emit(failedFixture("t2"));
    t.link.emit(rejected);
    await flush();
    expect(api.relayed.map((e) => e.type)).toEqual(["started", "completed", "failed", "rejected"]);
  });

  it("répartit après chaque fin relayée (terminée ou en échec), jamais après un refus ni un démarrage", async () => {
    const t = tab(api);
    t.link.emit(snapshot());
    await flush();
    expect(api.claimRequests).toHaveLength(1);
    t.link.emit(startedFixture("t1"));
    await flush();
    expect(api.claimRequests).toHaveLength(1);
    t.link.emit({
      type: "rejected",
      taskId: "t4",
      agentId: "agent-1",
      attemptId: "attempt-t4",
      reason: "agent_busy",
      message: "occupé",
    });
    await flush();
    expect(api.claimRequests).toHaveLength(1);
    t.link.emit(completedFixture("t1"));
    await flush();
    expect(api.claimRequests).toHaveLength(2);
    t.link.emit(failedFixture("t2"));
    await flush();
    expect(api.claimRequests).toHaveLength(3);
  });

  it("n'inclut dans `alive` que les démarrages vus depuis le snapshot de la connexion courante", async () => {
    const t = tab(api);
    t.link.emit(startedFixture("ancien"));
    await flush();
    t.link.emit(snapshot());
    t.link.emit(startedFixture("t7"));
    await flush();
    expect(api.reconciled[0]).toEqual([{ taskId: "t7", attemptId: "attempt-t7" }]);
  });

  it("une nouvelle connexion (unlinked puis snapshot) repart d'une réconciliation neuve", async () => {
    const t = tab(api);
    t.link.emit(snapshot());
    await flush();
    t.link.emit({ type: "unlinked" });
    t.link.emit(
      snapshot({ running: [{ taskId: "t1", agentId: "agent-1", attemptId: "attempt-t1" }] }),
    );
    await flush();
    expect(api.reconciled).toEqual([[], [{ taskId: "t1", attemptId: "attempt-t1" }]]);
  });

  it("ne répartit plus après unlinked, ni par le passage périodique", async () => {
    const t = tab(api);
    t.link.emit(snapshot());
    await flush();
    t.link.emit({ type: "unlinked" });
    const before = api.claimRequests.length;
    await t.run.requestDispatch();
    t.scheduler.advance(120_000);
    await flush();
    expect(api.claimRequests).toHaveLength(before);
  });

  it("une déconnexion pendant la réconciliation empêche la répartition qui la suit", async () => {
    const t = tab(api);
    let release!: () => void;
    const original = api.reconcile.bind(api);
    api.reconcile = async (alive) => {
      await new Promise<void>((resolve) => (release = resolve));
      return original(alive);
    };
    t.link.emit(snapshot());
    await flush();
    t.link.emit({ type: "unlinked" });
    release();
    await flush();
    expect(api.claimRequests).toEqual([]);
  });

  it("le passage périodique répartit tant que l'ordinateur est relié", async () => {
    const t = tab(api);
    t.link.emit(snapshot());
    await flush();
    api.assignable = [assignmentFixture("t1")];
    t.scheduler.advance(30_000);
    await flush();
    expect(t.link.launched.map((a) => a.taskId)).toEqual(["t1"]);
  });

  it("deux onglets : une seule réservation, donc un seul task.assign", async () => {
    const a = tab(api);
    const b = tab(api);
    api.assignable = [assignmentFixture("t1")];
    a.link.emit(snapshot());
    b.link.emit(snapshot());
    await flush();
    expect(a.link.launched.length + b.link.launched.length).toBe(1);
  });

  it("à la reconnexion, rien n'est renvoyé", async () => {
    const t = tab(api);
    api.assignable = [assignmentFixture("t1")];
    t.link.emit(snapshot());
    await flush();
    t.link.emit({ type: "unlinked" });
    t.link.emit(
      snapshot({ running: [{ taskId: "t1", agentId: "agent-1", attemptId: "attempt-t1" }] }),
    );
    await flush();
    expect(t.link.launched.map((x) => x.taskId)).toEqual(["t1"]);
  });

  it("l'arrêt se désabonne du lien", async () => {
    const t = tab(api);
    t.stop();
    expect(t.link.listenerCount).toBe(0);
    t.link.emit(snapshot());
    await flush();
    expect(api.reconciled).toEqual([]);
  });

  it("les relais des événements en direct attendent la fin de la réconciliation (file série)", async () => {
    const t = tab(api);
    const log: string[] = [];
    const reconcile = api.reconcile.bind(api);
    api.reconcile = async (alive) => {
      log.push("reconcile:début");
      await flush();
      log.push("reconcile:fin");
      return reconcile(alive);
    };
    const relay = api.relayLifecycleEvent.bind(api);
    api.relayLifecycleEvent = async (event) => {
      log.push(`relay:${event.type}`);
      return relay(event);
    };
    t.link.emit(snapshot());
    t.link.emit(completedFixture("t1"));
    await flush(100);
    expect(log).toEqual(["reconcile:début", "reconcile:fin", "relay:completed"]);
  });

  it("plafonne la capacité annoncée par le snapshot à 64 pour la réservation", async () => {
    const t = tab(api);
    t.link.emit(snapshot({ capacity: 500 }));
    await flush();
    expect(MAX_DISPATCH_CAPACITY).toBe(64);
    expect(api.claimRequests).toEqual([64]);
  });

  describe("relais en échec : aucune répartition tant qu'un relais est en attente", () => {
    it("pas de réservation (demande locale ni passage périodique) pendant le rejeu, puis reprise", async () => {
      const t = tab(api);
      t.link.emit(snapshot());
      await flush();
      expect(api.claimRequests).toHaveLength(1);
      api.relayFailure = { kind: "unavailable" };
      t.link.emit(startedFixture("t1"));
      await flush();
      void t.run.requestDispatch();
      await t.tick(65_000);
      expect(api.claimRequests).toHaveLength(1);
      expect(api.relayed.length).toBeGreaterThan(3);
      api.relayFailure = null;
      await t.tick(35_000);
      expect(api.claimRequests.length).toBeGreaterThan(1);
    });

    it("une fin en échec (5xx) est rejouée, puis la tâche quitte « en cours » et la répartition repart", async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        tasks: [
          taskFixture({
            status: "in_progress",
            attempt: { id: "attempt-task-1", claimedAt: 1_000 },
          }),
        ],
      });
      const server = new ServerBackedOrganisationApi(world);
      const t = tab(server);
      t.link.emit(
        snapshot({
          running: [{ taskId: "task-1", agentId: "agent-1", attemptId: "attempt-task-1" }],
        }),
      );
      await flush();
      const claimsBefore = server.claimRequests.length;
      server.relayFailure = { kind: "unavailable" };
      t.link.emit(completedFixture("task-1"));
      await t.tick(10_000);
      expect(world.uow.snapshot().tasks[0]?.status).toBe("in_progress");
      server.relayFailure = null;
      await t.tick(20_000);
      expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "review", result: "ok" });
      expect(server.claimRequests.length).toBeGreaterThan(claimsBefore);
    });

    it("scénario : started X en échec, réservation expirée, fin de X : la fin est écrite et rien n'est ré-affecté", async () => {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        tasks: [taskFixture()],
      });
      const server = new ServerBackedOrganisationApi(world);
      const t = tab(server);
      t.link.emit(snapshot({ capacity: 2 }));
      // Attente par condition : le nombre de tours de micro-tâches dépend de la profondeur du serveur.
      await vi.waitFor(() => expect(t.link.launched).toHaveLength(1));
      const attemptId = t.link.launched[0]!.attemptId;
      server.relayFailure = { kind: "unavailable" };
      t.link.emit({ type: "started", taskId: "task-1", agentId: "agent-1", attemptId });
      await t.tick(5_000);
      // Trente secondes plus tard côté serveur : la réservation a expiré.
      world.clock.advance(DISPATCH_LEASE_MS + 1_000);
      await t.tick(70_000);
      expect(t.link.launched).toHaveLength(1);
      server.relayFailure = null;
      await t.tick(35_000);
      t.link.emit({ ...completedFixture("task-1"), attemptId });
      await t.tick(2_000);
      expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "review", result: "ok" });
      expect(t.link.launched).toHaveLength(1);
    });
  });

  it("à la perte du lien, un relais en attente reste en file et est rejoué (le serveur est idempotent)", async () => {
    const t = tab(api);
    t.link.emit(snapshot());
    await flush();
    api.relayFailure = { kind: "unavailable" };
    t.link.emit(completedFixture("t1"));
    await flush();
    t.link.emit({ type: "unlinked" });
    api.relayFailure = null;
    await t.tick(2_000);
    expect(api.relayed.map((e) => e.type)).toEqual(["completed", "completed"]);
    expect(t.scheduler.pendingDelays).toEqual([]);
  });

  describe("redémarrage après arrêt (StrictMode, Fast Refresh)", () => {
    it("start → stop → start → snapshot → réservation → started : le relais appelle l'API", async () => {
      const t = tab(api);
      t.stop();
      t.run.start();
      api.assignable = [assignmentFixture("t1")];
      t.link.emit(snapshot());
      await flush();
      expect(t.link.launched.map((a) => a.taskId)).toEqual(["t1"]);
      t.link.emit(startedFixture("t1"));
      await flush();
      expect(api.relayed).toEqual([startedFixture("t1")]);
      t.link.emit(completedFixture("t1"));
      await flush();
      expect(api.relayed.map((e) => e.type)).toEqual(["started", "completed"]);
    });
  });

  describe("snapshot rejoué à un abonné tardif : capacité seulement", () => {
    const old = (over: Partial<SnapshotNotice> = {}) => snapshot({ replayed: true, ...over });

    it("ne réconcilie pas et ne relaie ni fin ni démarrage", async () => {
      const t = tab(api);
      t.link.emit(
        old({
          running: [{ taskId: "t1", agentId: "agent-1", attemptId: "attempt-t1" }],
          finished: [completedFixture("t2")],
        }),
      );
      await flush();
      expect(api.reconciled).toEqual([]);
      expect(api.relayed).toEqual([]);
    });

    it("ouvre la répartition avec la capacité du snapshot rejoué", async () => {
      const t = tab(api);
      api.assignable = [assignmentFixture("t1")];
      t.link.emit(old({ capacity: 5 }));
      await flush();
      expect(api.claimRequests).toEqual([5]);
      expect(t.link.launched.map((a) => a.taskId)).toEqual(["t1"]);
    });

    it("un snapshot frais (reconnexion) réconcilie toujours", async () => {
      const t = tab(api);
      t.link.emit(old());
      await flush();
      t.link.emit(snapshot());
      await flush();
      expect(api.reconciled).toEqual([[]]);
    });
  });

  describe("arrêt (démontage)", () => {
    it("après l'arrêt, le passage périodique ne réserve ni ne lance plus rien", async () => {
      const t = tab(api);
      t.link.emit(snapshot());
      await flush();
      const before = api.claimRequests.length;
      t.stop();
      api.assignable = [assignmentFixture("t1")];
      t.scheduler.advance(30_000);
      await flush();
      expect(api.claimRequests).toHaveLength(before);
      expect(t.link.launched).toEqual([]);
      expect(t.scheduler.pendingDelays).toEqual([]);
    });

    it("l'arrêt annule le rejeu d'un relais en attente", async () => {
      const t = tab(api);
      t.link.emit(snapshot());
      await flush();
      api.relayFailure = { kind: "unavailable" };
      t.link.emit(completedFixture("t1"));
      await flush();
      expect(t.scheduler.pendingDelays).toContain(1_000);
      t.stop();
      expect(t.scheduler.pendingDelays).toEqual([]);
      const relays = api.relayed.length;
      await t.tick(60_000);
      expect(api.relayed).toHaveLength(relays);
    });

    it("l'arrêt vide les démarrages vus : un snapshot tardif ne les rapporte pas", async () => {
      const t = tab(api);
      t.link.emit(snapshot());
      await flush();
      t.link.emit(startedFixture("t7"));
      await flush();
      t.stop();
      await t.run.handle(snapshot());
      expect(api.reconciled.at(-1)).toEqual([]);
    });
  });
});

describe("RunTaskExecution : sessions vivantes annoncées à la répartition (#468)", () => {
  let api: FakeOrganisationApi;

  beforeEach(() => {
    api = new FakeOrganisationApi();
  });

  const session = (taskId: string) => ({ taskId, attemptId: `attempt-${taskId}` });
  const running = (taskId: string) => ({ ...session(taskId), agentId: "agent-1" });

  /** Onglet relié, instantané réconcilié. */
  async function linked(over: Partial<SnapshotNotice> = {}) {
    const t = tab(api);
    t.link.emit(snapshot(over));
    await flush();
    const announced = async () => {
      await t.run.requestDispatch();
      return api.claimAlive.at(-1);
    };
    return { ...t, announced };
  }

  it("annonce les sessions de l'instantané, et une liste vide quand rien ne tourne", async () => {
    const t = await linked({ running: [running("t1")] });
    expect(await t.announced()).toEqual([session("t1")]);
    t.link.emit(snapshot());
    await flush();
    expect(await t.announced()).toEqual([]);
  });

  it("ajoute un démarrage, même reçu juste avant un passage", async () => {
    const t = await linked();
    t.link.emit(startedFixture("t2"));
    expect(await t.announced()).toEqual([session("t2")]);
    expect(api.relayed).toHaveLength(1);
  });

  it.each([
    ["terminée", completedFixture("t1")],
    ["en échec", failedFixture("t1")],
    ["sur une question", { type: "question", ...running("t1"), question: "?" } as const],
  ])("retire une session %s", async (_label, end) => {
    const t = await linked({ running: [running("t1"), running("t2")] });
    t.link.emit(end);
    await flush();
    expect(api.claimAlive.at(-1)).toEqual([session("t2")]);
  });

  it("garde une tâche en pause : l'ordinateur tient encore sa session (#423)", async () => {
    const t = await linked({ running: [running("t1")] });
    t.link.emit({ type: "paused", ...running("t1") });
    await flush();
    expect(api.claimAlive.at(-1)).toEqual([session("t1")]);
  });

  it.each([false, true])(
    "annonce les tâches en pause de l'instantané (rejoué : %s)",
    async (replayed) => {
      const t = await linked({
        running: [running("t1")],
        paused: [running("t2")],
        ...(replayed ? { replayed } : {}),
      });
      expect(await t.announced()).toEqual([session("t2"), session("t1")]);
    },
  );

  it("un snapshot rejoué initialise la liste", async () => {
    const t = tab(api);
    t.link.emit(snapshot({ running: [running("t1")], replayed: true }));
    await flush();
    expect(api.claimAlive).toEqual([[session("t1")]]);
  });

  it("une reconnexion repart du nouvel instantané", async () => {
    const t = await linked({ running: [running("t1")] });
    t.link.emit({ type: "unlinked" });
    t.link.emit(snapshot({ running: [running("t2")] }));
    await flush();
    expect(api.claimAlive.at(-1)).toEqual([session("t2")]);
  });

  it("après unlinked, un snapshot rejoué ne garde rien de l'ancienne liste", async () => {
    const t = await linked({ running: [running("t1")] });
    t.link.emit({ type: "unlinked" });
    t.link.emit(snapshot({ replayed: true }));
    await flush();
    expect(api.claimAlive.at(-1)).toEqual([]);
  });

  describe("envois restés sans réponse", () => {
    /** L'onglet reçoit la même tâche à répartir, sous une tentative neuve, `times` fois. */
    async function resend(
      { api, t }: { api: FakeOrganisationApi; t: ReturnType<typeof tab> },
      from: number,
      times: number,
    ) {
      for (let n = from; n < from + times; n += 1) {
        api.assignable = [{ ...assignmentFixture("t1"), attemptId: `essai-${n}` }];
        await t.run.requestDispatch();
        await flush();
      }
    }

    async function linkedTab() {
      const api = new FakeOrganisationApi();
      const t = tab(api);
      t.link.emit(snapshot());
      await flush();
      return { api, t };
    }

    it("au-delà du plafond : rien n'est envoyé, un refus lisible est relayé, le compte repart", async () => {
      const w = await linkedTab();
      await resend(w, 1, MAX_UNANSWERED_LAUNCHES + 1);
      expect(w.t.link.launched).toHaveLength(MAX_UNANSWERED_LAUNCHES);
      expect(w.api.relayed).toEqual([
        {
          type: "rejected",
          taskId: "t1",
          agentId: assignmentFixture("t1").agent.id,
          attemptId: `essai-${MAX_UNANSWERED_LAUNCHES + 1}`,
          reason: "invalid_command",
          message: UNANSWERED_LAUNCH_MESSAGE,
        },
      ]);
      // « Relancer » : l'utilisateur obtient de nouveaux essais.
      await resend(w, 10, 1);
      expect(w.t.link.launched).toHaveLength(MAX_UNANSWERED_LAUNCHES + 1);
    });

    it("une réponse ou une nouvelle connexion remet le compte à zéro", async () => {
      const w = await linkedTab();
      await resend(w, 1, MAX_UNANSWERED_LAUNCHES);
      w.t.link.emit(startedFixture("t1"));
      await flush();
      await resend(w, 10, MAX_UNANSWERED_LAUNCHES);
      w.t.link.emit({ type: "unlinked" });
      w.t.link.emit(snapshot());
      await flush();
      await resend(w, 20, MAX_UNANSWERED_LAUNCHES);
      expect(w.t.link.launched).toHaveLength(3 * MAX_UNANSWERED_LAUNCHES);
    });
  });

  describe("avec le vrai serveur : reprise d'une étape jamais démarrée", () => {
    async function workflowTab() {
      const world = createOrganisationWorld();
      await world.put({
        offices: [officeFixture()],
        agents: [agentFixture()],
        workflows: [
          workflowFixture({
            id: "wf",
            steps: workflowFixture().steps.map((step) => ({ ...step, agentId: "agent-1" })),
          }),
        ],
        tasks: [taskFixture({ status: "backlog", agentId: null })],
      });
      const started = await new StartWorkflowRun(...world.deps).execute("task-1", {
        workflowId: "wf",
      });
      expect(started.ok).toBe(true);
      const server = new ServerBackedOrganisationApi(world);
      const t = tab(server);
      t.link.emit(snapshot({ capacity: 2 }));
      await vi.waitFor(() => expect(t.link.launched).toHaveLength(1));
      const first = t.link.launched[0]!;
      const ref = { taskId: first.taskId, agentId: first.agent.id, attemptId: first.attemptId };
      /** La réservation expire côté serveur, puis des passages périodiques ont lieu. */
      const expire = async () => {
        world.clock.advance(DISPATCH_LEASE_MS + 1_000);
        await t.tick(70_000);
      };
      return { ...t, world, ref, expire };
    }

    it("jamais démarrée : relancée sans rechargement", async () => {
      const t = await workflowTab();
      await t.expire();
      await vi.waitFor(() => expect(t.link.launched).toHaveLength(2));
      expect(t.link.launched[1]!.attemptId).not.toBe(t.ref.attemptId);
    });

    it("démarrée : jamais lancée deux fois", async () => {
      const t = await workflowTab();
      t.link.emit({ type: "started", ...t.ref });
      await t.expire();
      expect(t.link.launched).toHaveLength(1);
    });

    it("jamais de réponse : renvoyée un nombre limité de fois, puis en pause avec un motif", async () => {
      const t = await workflowTab();
      for (let pass = 0; pass < MAX_UNANSWERED_LAUNCHES + 2; pass += 1) await t.expire();
      expect(t.link.launched).toHaveLength(MAX_UNANSWERED_LAUNCHES);
      const paused = t.world.uow.snapshot().workflowRuns[0]!;
      expect(paused).toMatchObject({ status: "paused", pauseMessage: UNANSWERED_LAUNCH_MESSAGE });
      expect(paused.history.at(-1)).toMatchObject({ invalidCommand: true });
    });

    it("sans réponse puis démarrée : jamais mise en pause", async () => {
      const t = await workflowTab();
      for (let pass = 1; pass < MAX_UNANSWERED_LAUNCHES; pass += 1) await t.expire();
      const last = t.link.launched.at(-1)!;
      t.link.emit({
        type: "started",
        taskId: last.taskId,
        agentId: last.agent.id,
        attemptId: last.attemptId,
      });
      await t.expire();
      await t.expire();
      expect(t.link.launched).toHaveLength(MAX_UNANSWERED_LAUNCHES);
      expect(t.world.uow.snapshot().workflowRuns[0]).toMatchObject({ status: "running" });
    });

    it("toujours refusée : envoyée une fois, puis attend l'utilisateur", async () => {
      const t = await workflowTab();
      t.link.emit({ type: "rejected", ...t.ref, reason: "invalid_command", message: "refusé" });
      await t.tick(2_000);
      await t.expire();
      await t.expire();
      expect(t.link.launched).toHaveLength(1);
      expect(t.world.uow.snapshot().workflowRuns[0]).toMatchObject({ status: "paused" });
    });
  });
});
