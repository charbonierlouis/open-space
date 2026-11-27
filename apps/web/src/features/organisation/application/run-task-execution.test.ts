import { beforeEach, describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { FakeTaskExecutionLink } from "../../../testing/fake-task-execution-link";
import { flush } from "../../../testing/flush";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import {
  assignmentFixture,
  completedFixture,
  failedFixture,
  startedFixture,
} from "../../../testing/organisation-fixtures";
import { DispatchTasks } from "./dispatch-tasks";
import { ReconcileTaskExecution } from "./reconcile-task-execution";
import { RelayTaskLifecycle } from "./relay-task-lifecycle";
import { RunTaskExecution } from "./run-task-execution";
import { SerialQueue } from "./serial-queue";
import type { SnapshotNotice } from "./task-execution";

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
  const run = new RunTaskExecution(
    link,
    new RelayTaskLifecycle(api, reload, queue),
    new ReconcileTaskExecution(api, reload),
    new DispatchTasks(api, link, scheduler),
    queue,
  );
  const stop = run.start();
  return { link, scheduler, run, stop, reloads: () => reloads };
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
});
