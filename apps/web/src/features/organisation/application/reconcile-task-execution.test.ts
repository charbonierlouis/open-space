import { describe, expect, it } from "vitest";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import {
  completedFixture,
  failedFixture,
  startedFixture,
} from "../../../testing/organisation-fixtures";
import { ReconcileTaskExecution } from "./reconcile-task-execution";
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
    const reconcile = new ReconcileTaskExecution(api, async () => {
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
    await new ReconcileTaskExecution(api, async () => {}).execute(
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
    await new ReconcileTaskExecution(api, async () => {}).execute(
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
    await new ReconcileTaskExecution(api, async () => {}).execute(
      snapshot({ running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }] }),
      () => [{ taskId: "t3", attemptId: "attempt-t3" }],
    );
    expect(api.reconciled[0]).toHaveLength(1);
  });

  it("réconcilie même sans rien à relayer (liste vide : tout ce qui est en cours est perdu)", async () => {
    const api = new LoggingApi();
    await new ReconcileTaskExecution(api, async () => {}).execute(snapshot(), () => []);
    expect(api.reconciled).toEqual([[]]);
  });

  it("ne réconcilie pas si un relais a échoué (une tâche terminée serait déclarée perdue) mais recharge", async () => {
    const api = new LoggingApi();
    api.relayFailure = { kind: "unavailable" };
    let reloads = 0;
    const reconciled = await new ReconcileTaskExecution(
      api,
      async () => void (reloads += 1),
    ).execute(snapshot({ finished: [failedFixture("t1")] }), () => []);
    expect(reconciled).toBe(false);
    expect(api.reconciled).toEqual([]);
    expect(reloads).toBe(1);
  });

  it("recharge même quand la réconciliation échoue, et le signale", async () => {
    const api = new LoggingApi();
    api.reconcileFailure = { kind: "unavailable" };
    let reloads = 0;
    const reconciled = await new ReconcileTaskExecution(
      api,
      async () => void (reloads += 1),
    ).execute(
      snapshot({ running: [{ taskId: "t3", agentId: "a3", attemptId: "attempt-t3" }] }),
      () => [],
    );
    expect(reconciled).toBe(false);
    expect(reloads).toBe(1);
    expect(startedFixture("t3").type).toBe("started");
  });
});
