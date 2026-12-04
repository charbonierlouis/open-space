import { describe, expect, it } from "vitest";
import { FakeTaskExecutionLink } from "../../../testing/fake-task-execution-link";
import { flush } from "../../../testing/flush";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { ServerBackedOrganisationApi } from "../../../testing/server-backed-organisation-api";
import { DispatchTasks } from "./dispatch-tasks";
import { SerialQueue } from "./serial-queue";

// Critère #138 : une tâche d'un bureau sans projet n'atteint jamais le lien vers le bridge.
// Répartiteur du navigateur + vrais cas d'usage serveur + faux lien (aucun vrai socket).
async function setup(workingDirectory: string) {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture({ workingDirectory })],
    agents: [agentFixture({ id: "agent-1" })],
    tasks: [taskFixture()],
  });
  const link = new FakeTaskExecutionLink();
  const dispatch = new DispatchTasks(
    new ServerBackedOrganisationApi(world),
    link,
    new ManualScheduler(),
    new SerialQueue(),
  );
  dispatch.open(4);
  return { world, link, dispatch };
}

describe("DispatchTasks + serveur : bureau sans projet (#138)", () => {
  it("bridge relié, bureau sans projet : aucun lancement, la tâche reste à faire", async () => {
    const { world, link, dispatch } = await setup("");
    await dispatch.request();
    await flush();
    expect(link.launched).toEqual([]);
    expect(world.uow.snapshot().tasks[0]).toMatchObject({ status: "todo", attempt: null });
  });

  it("une fois le projet choisi, la tâche part au bridge avec son dossier", async () => {
    const { world, link, dispatch } = await setup("");
    await dispatch.request();
    await world.put({ offices: [officeFixture({ workingDirectory: "boutique" })] });
    await dispatch.request();
    await flush();
    expect(link.launched).toHaveLength(1);
    expect(link.launched[0]).toMatchObject({ taskId: "task-1", workingDirectory: "boutique" });
  });
});
