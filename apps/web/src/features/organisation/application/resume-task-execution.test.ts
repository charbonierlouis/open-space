import { describe, expect, it } from "vitest";
import { FakeTaskExecutionLink } from "../../../testing/fake-task-execution-link";
import { flush } from "../../../testing/flush";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ServerBackedOrganisationApi } from "../../../testing/server-backed-organisation-api";
import { DispatchTasks } from "./dispatch-tasks";
import { ReconcileTaskExecution } from "./reconcile-task-execution";
import { RelayTaskLifecycle } from "./relay-task-lifecycle";
import { ResumeTaskExecution } from "./resume-task-execution";
import { RunTaskExecution } from "./run-task-execution";
import { SerialQueue } from "./serial-queue";

/** Un onglet branché sur le vrai serveur (en mémoire), avec une tâche en pause. */
async function pausedTask() {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture({ workingDirectory: "projet" })],
    agents: [agentFixture(), agentFixture({ id: "agent-2", name: "Bob" })],
    tasks: [
      taskFixture(),
      taskFixture({ id: "task-2", agentId: "agent-2", createdAt: 2, status: "todo" }),
    ],
  });
  const api = new ServerBackedOrganisationApi(world);
  const link = new FakeTaskExecutionLink();
  const queue = new SerialQueue();
  const scheduler = new ManualScheduler();
  let reloads = 0;
  const reload = async () => void (reloads += 1);
  const relay = new RelayTaskLifecycle(api, reload, queue, scheduler);
  const dispatch = new DispatchTasks(api, link, scheduler, queue);
  const resumption = new ResumeTaskExecution(api, link, relay, queue, reload, () =>
    dispatch.announcedCapacity(),
  );
  const run = new RunTaskExecution(
    link,
    relay,
    new ReconcileTaskExecution(api, reload, relay),
    dispatch,
    queue,
    resumption,
  );
  run.start();
  link.emit({ type: "snapshot", capacity: 1, running: [], paused: [], finished: [] });
  await flush(500);
  const first = link.launched[0]!;
  const ref = { taskId: first.taskId, agentId: first.agent.id, attemptId: first.attemptId };
  link.emit({ type: "started", ...ref });
  await flush(500);
  link.emit({ type: "paused", ...ref });
  await flush(500);
  const task = () => world.uow.snapshot().tasks.find((t) => t.id === "task-1")!;
  return { api, link, run, ref, task, reloads: () => reloads };
}

describe("pause et reprise côté navigateur (#423)", () => {
  it("une pause relayée libère la place : la tâche suivante part aussitôt", async () => {
    const { link, task } = await pausedTask();
    expect(task().pausedAt).not.toBeNull();
    expect(link.launched.map((a) => a.taskId)).toEqual(["task-1", "task-2"]);
  });

  it("sans place, rien n'est envoyé et le motif est rendu", async () => {
    const { run, link, task } = await pausedTask();
    expect(await run.resume("task-1")).toEqual({
      sent: false,
      message: "Toutes les places sont prises : réessayez quand un agent aura fini.",
    });
    expect(link.resumed).toEqual([]);
    expect(task().pausedAt).not.toBeNull();
  });

  it("envoie la configuration du serveur, sous la même tentative", async () => {
    const { run, link, ref, task } = await pausedTask();
    link.emit({ type: "snapshot", capacity: 2, running: [], paused: [ref], finished: [] });
    await flush(500);
    expect(await run.resume("task-1")).toEqual({ sent: true });
    expect(link.resumed).toMatchObject([
      { taskId: "task-1", attemptId: ref.attemptId, agent: { id: "agent-1" } },
    ]);
    expect(task().pausedAt).toBeNull();
  });

  it("refus de l'ordinateur : la pause est rétablie", async () => {
    const { run, link, ref, task } = await pausedTask();
    link.emit({ type: "snapshot", capacity: 2, running: [], paused: [ref], finished: [] });
    await flush(500);
    await run.resume("task-1");
    link.emit({ type: "resume_refused", taskId: "task-1", attemptId: ref.attemptId });
    await flush(500);
    expect(task().pausedAt).not.toBeNull();
  });

  it("ordinateur coupé au moment de l'envoi : la pause est rétablie", async () => {
    const { run, link, ref, task } = await pausedTask();
    link.emit({ type: "snapshot", capacity: 2, running: [], paused: [ref], finished: [] });
    await flush(500);
    link.linked = false;
    expect(await run.resume("task-1")).toMatchObject({ sent: false });
    expect(task().pausedAt).not.toBeNull();
  });

  it("ordinateur non relié : rien n'est demandé au serveur", async () => {
    const { api, run, link } = await pausedTask();
    link.emit({ type: "unlinked" });
    expect(await run.resume("task-1")).toEqual({
      sent: false,
      message: "L'ordinateur n'est pas relié. Ouvrez Open Space sur votre ordinateur.",
    });
    expect(api.resumeRequests).toEqual([]);
  });

  it("à la reconnexion, les tâches en pause sont rapportées comme telles", async () => {
    const { api, link, ref, task } = await pausedTask();
    link.emit({ type: "snapshot", capacity: 2, running: [], paused: [ref], finished: [] });
    await flush(500);
    expect(api.reconciled.at(-1)).toEqual([
      { taskId: ref.taskId, attemptId: ref.attemptId, paused: true },
    ]);
    expect(task().pausedAt).not.toBeNull();
  });
});
