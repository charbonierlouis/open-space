import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import {
  completedFixture,
  failedFixture,
  startedFixture,
} from "../../../testing/organisation-fixtures";
import { flush } from "../../../testing/flush";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { ReconcileTaskExecution } from "./reconcile-task-execution";
import { RelayTaskLifecycle } from "./relay-task-lifecycle";
import { SerialQueue } from "./serial-queue";
import type { SnapshotNotice } from "./task-execution";

/** Faux qui journalise tous les appels dans l'ordre. */
class LoggingApi extends FakeOrganisationApi {
  readonly log: string[] = [];
  override async relayLifecycleEvent(
    ...args: Parameters<FakeOrganisationApi["relayLifecycleEvent"]>
  ) {
    this.log.push(`relay:${args[0].type}:${args[0].taskId}`);
    return super.relayLifecycleEvent(...args);
  }
  override async reconcile(...args: Parameters<FakeOrganisationApi["reconcile"]>) {
    this.log.push("reconcile");
    return super.reconcile(...args);
  }
}

const noReload = async () => {};
/** Réconciliation câblée comme en production : les relais passent par le relais rejoué. */
function build(api: FakeOrganisationApi, reload: () => Promise<void> = noReload) {
  const scheduler = new ManualScheduler();
  const relay = new RelayTaskLifecycle(api, reload, new SerialQueue(), scheduler);
  return { scheduler, relay, reconcile: new ReconcileTaskExecution(api, reload, relay) };
}

const snapshot = (over: Partial<SnapshotNotice> = {}): SnapshotNotice => ({
  type: "snapshot",
  capacity: 3,
  running: [],
  finished: [],
  ...over,
});

describe("ReconcileTaskExecution", () => {
  it("relaie les fins, puis les démarrages, puis réconcilie, puis recharge", async () => {
    const api = new LoggingApi();
    const { reconcile } = build(api, async () => {
      api.log.push("reload");
    });
    const reconciled = await reconcile.execute(
      snapshot({
        running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }],
        finished: [completedFixture("t1"), failedFixture("t2")],
      }),
      () => [],
    );
    expect(reconciled).toBe(true);
    expect(api.log).toEqual([
      "relay:completed:t1",
      "relay:failed:t2",
      "relay:started:t3",
      "reconcile",
      "reload",
    ]);
  });

  it("rapporte comme vivantes les tâches en cours du snapshot", async () => {
    const api = new LoggingApi();
    await build(api).reconcile.execute(
      snapshot({ running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }] }),
      () => [],
    );
    expect(api.reconciled).toEqual([[{ taskId: "t3", attemptId: "attempt-t3" }]]);
  });

  it("ajoute les démarrages vus sur la connexion depuis le snapshot, lus au moment de réconcilier", async () => {
    const api = new LoggingApi();
    const startedSince: { taskId: string; attemptId: string }[] = [];
    // Un `task.started` arrive pendant le relais des fins du snapshot.
    const original = api.relayLifecycleEvent.bind(api);
    api.relayLifecycleEvent = async (event) => {
      startedSince.push({ taskId: "t9", attemptId: "attempt-t9" });
      return original(event);
    };
    await build(api).reconcile.execute(
      snapshot({
        running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }],
        finished: [completedFixture("t1")],
      }),
      () => startedSince,
    );
    expect(api.reconciled[0]).toEqual([
      { taskId: "t3", attemptId: "attempt-t3" },
      { taskId: "t9", attemptId: "attempt-t9" },
    ]);
  });

  it("ne duplique pas une session déjà dans le snapshot", async () => {
    const api = new LoggingApi();
    await build(api).reconcile.execute(
      snapshot({ running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }] }),
      () => [{ taskId: "t3", attemptId: "attempt-t3" }],
    );
    expect(api.reconciled[0]).toHaveLength(1);
  });

  it("dédoublonne par tâche et plafonne `alive` à 64, en gardant les sessions du snapshot en priorité", async () => {
    const api = new LoggingApi();
    const running = Array.from({ length: 64 }, (_, i) => ({
      taskId: `r${i}`,
      agentId: "a",
      attemptId: `ar${i}`,
    }));
    const since = [
      { taskId: "r0", attemptId: "autre" },
      { taskId: "s1", attemptId: "as1" },
    ];
    await build(api).reconcile.execute(snapshot({ running }), () => since);
    const alive = api.reconciled[0]!;
    expect(alive).toHaveLength(64);
    expect(alive.map((s) => s.taskId)).toEqual(running.map((s) => s.taskId));
    expect(alive[0]).toEqual({ taskId: "r0", attemptId: "ar0" });
  });

  it("garde un démarrage récent quand il reste de la place", async () => {
    const api = new LoggingApi();
    await build(api).reconcile.execute(snapshot(), () => [{ taskId: "s1", attemptId: "as1" }]);
    expect(api.reconciled[0]).toEqual([{ taskId: "s1", attemptId: "as1" }]);
  });

  it("réconcilie même sans rien à relayer (liste vide : tout ce qui est en cours est perdu)", async () => {
    const api = new LoggingApi();
    await build(api).reconcile.execute(snapshot(), () => []);
    expect(api.reconciled).toEqual([[]]);
  });

  it("rejoue un relais en panne passagère avant de réconcilier (jamais de tâche perdue à tort)", async () => {
    const api = new LoggingApi();
    api.relayFailure = { kind: "unavailable" };
    const { reconcile, scheduler } = build(api);
    const done = reconcile.execute(snapshot({ finished: [failedFixture("t1")] }), () => []);
    await flush();
    expect(api.reconciled).toEqual([]);
    api.relayFailure = null;
    scheduler.advance(1_000);
    expect(await done).toBe(true);
    expect(api.log).toEqual(["relay:failed:t1", "relay:failed:t1", "reconcile"]);
  });

  it("un refus définitif (tâche supprimée : fin rejouée refusée en 4xx) ne bloque pas la réconciliation", async () => {
    const api = new LoggingApi();
    api.relayFailure = { kind: "rejected", code: "invalid", message: "non" };
    let reloads = 0;
    const { reconcile } = build(api, async () => void (reloads += 1));
    const reconciled = await reconcile.execute(
      snapshot({
        finished: [failedFixture("t1")],
        running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }],
      }),
      () => [],
    );
    expect(reconciled).toBe(true);
    expect(api.log).toEqual(["relay:failed:t1", "relay:started:t3", "reconcile"]);
    expect(reloads).toBe(1);
  });

  it("si l'arrêt interrompt le rejeu, la réconciliation n'a pas lieu", async () => {
    const api = new LoggingApi();
    api.relayFailure = { kind: "unavailable" };
    const { reconcile, relay } = build(api);
    const done = reconcile.execute(snapshot({ finished: [failedFixture("t1")] }), () => []);
    await flush();
    relay.stop();
    expect(await done).toBe(false);
    expect(api.reconciled).toEqual([]);
  });

  it("recharge même quand la réconciliation échoue, et le signale", async () => {
    const api = new LoggingApi();
    api.reconcileFailure = { kind: "unavailable" };
    let reloads = 0;
    const reconciled = await build(api, async () => void (reloads += 1)).reconcile.execute(
      snapshot({ running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }] }),
      () => [],
    );
    expect(reconciled).toBe(false);
    expect(reloads).toBe(1);
    expect(startedFixture("t3").type).toBe("started");
  });
});
