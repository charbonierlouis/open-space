import { describe, expect, it } from "vitest";
import { MAX_WORKFLOW_STARTS_PER_TASK } from "@open-space/shared/domain";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { recordLocks } from "../../../testing/lock-recorder";
import type { AgentWorkflowStartRequest } from "../domain/agent-workflow-actions";
import type { Task } from "../domain/task";
import { StartWorkflowFromAgent } from "./start-workflow-from-agent";

const request = (
  action: Partial<AgentWorkflowStartRequest["action"]> = {},
  override: Partial<AgentWorkflowStartRequest> = {},
): AgentWorkflowStartRequest => ({
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { kind: "start_workflow", workflowId: "wf-1", taskId: "target", ...action },
  ...override,
});

/** Workflow de l'entreprise : « Rédiger » par Bob (bureau 2), puis « Relire » par Ada. */
const WORKFLOW = workflowFixture({
  id: "wf-1",
  name: "Rédiger puis relire",
  steps: workflowFixture().steps.map((step, index) => ({
    ...step,
    agentId: index === 0 ? "bob" : "agent-1",
  })),
});

const target = (override: Partial<Task> = {}): Task =>
  taskFixture({
    id: "target",
    title: "Texte à écrire",
    status: "backlog",
    agentId: null,
    createdByAgent: { agentId: "agent-1", sourceTaskId: "source", depth: 1, requestId: "r-task" },
    ...override,
  });

const setup = async (tasks: Task[] = [target()]) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [
      officeFixture(),
      officeFixture({ id: "office-2", name: "Marketing", slot: { x: 1, y: 0 } }),
      officeFixture({ id: "ceo-office", kind: "ceo", slot: { x: 2, y: 0 } }),
    ],
    agents: [
      agentFixture(),
      agentFixture({ id: "bob", name: "Bob", officeId: "office-2" }),
      agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "ceo-office" }),
    ],
    workflows: [WORKFLOW],
    tasks: [
      taskFixture({
        id: "source",
        title: "Préparer le lancement",
        status: "in_progress",
        attempt: { id: "attempt-1", claimedAt: 5 },
      }),
      ...tasks,
    ],
  });
  return world;
};

const runs = (world: Awaited<ReturnType<typeof setup>>) => world.uow.snapshot().workflowRuns;
const task = (world: Awaited<ReturnType<typeof setup>>, id: string) =>
  world.uow.snapshot().tasks.find((candidate) => candidate.id === id);

describe("StartWorkflowFromAgent", () => {
  it("lance le workflow sur la tâche créée depuis la même source : « En cours » chez l'agent de la première étape", async () => {
    const world = await setup();
    const outcome = await new StartWorkflowFromAgent(...world.deps).execute(request());
    expect(outcome).toEqual({
      status: "done",
      result: {
        kind: "start_workflow",
        taskId: "target",
        workflowId: "wf-1",
        runId: "id-1",
        agentId: "bob",
      },
    });
    expect(task(world, "target")).toMatchObject({
      status: "in_progress",
      agentId: "bob",
      officeId: "office-2",
    });
    expect(runs(world)).toMatchObject([
      {
        id: "id-1",
        taskId: "target",
        workflowId: "wf-1",
        status: "running",
        startedByAgent: { agentId: "agent-1", sourceTaskId: "source", requestId: "req-1" },
      },
    ]);
  });

  it("journalise le lancement attribué à l'agent qui le demande", async () => {
    const world = await setup();
    await new StartWorkflowFromAgent(...world.deps).execute(request());
    const [entry] = world.uow.snapshot().activity;
    expect(entry).toMatchObject({ kind: "workflow.started", agentId: "agent-1", taskId: "target" });
    expect(entry?.message).toContain("Rédiger puis relire");
    expect(entry?.message).toContain("Ada");
  });

  it("accepte aussi une tâche « À faire » déjà confiée à un agent", async () => {
    const world = await setup([target({ status: "todo", agentId: "agent-1" })]);
    expect(await new StartWorkflowFromAgent(...world.deps).execute(request())).toMatchObject({
      status: "done",
    });
  });

  it("est idempotent par requestId : une seule exécution, même résultat", async () => {
    const world = await setup();
    const useCase = new StartWorkflowFromAgent(...world.deps);
    const first = await useCase.execute(request());
    const second = await useCase.execute(request());
    expect(second).toEqual(first);
    expect(runs(world)).toHaveLength(1);
    expect(world.uow.snapshot().activity).toHaveLength(1);
  });

  it("reste idempotent quand la tâche source n'est plus en cours ou que la cible a avancé", async () => {
    const world = await setup();
    const useCase = new StartWorkflowFromAgent(...world.deps);
    const first = await useCase.execute(request());
    await world.put({ tasks: [taskFixture({ id: "source", status: "review" })] });
    expect(await useCase.execute(request())).toEqual(first);
    expect(runs(world)).toHaveLength(1);
  });

  it("refuse un requestId déjà employé par une autre demande", async () => {
    const world = await setup([
      target(),
      target({
        id: "other",
        title: "Autre",
        createdByAgent: { agentId: "agent-1", sourceTaskId: "source", depth: 1, requestId: "r-2" },
      }),
    ]);
    const useCase = new StartWorkflowFromAgent(...world.deps);
    await useCase.execute(request());
    expect(await useCase.execute(request({ taskId: "other" }))).toMatchObject({
      status: "refused",
      code: "invalid_action",
    });
    expect(runs(world)).toHaveLength(1);
  });

  describe("tâche cible refusée (task_not_launchable), rien ne change", () => {
    const refusal = async (
      tasks: Task[],
      action: Partial<AgentWorkflowStartRequest["action"]> = {},
    ) => {
      const world = await setup(tasks);
      const outcome = await new StartWorkflowFromAgent(...world.deps).execute(request(action));
      expect(runs(world)).toEqual([]);
      return outcome;
    };

    it("la tâche en cours de l'agent (la source)", async () => {
      expect(await refusal([], { taskId: "source" })).toMatchObject({
        status: "refused",
        code: "task_not_launchable",
      });
    });

    it("une tâche absente", async () => {
      expect(await refusal([], { taskId: "ghost" })).toMatchObject({
        code: "task_not_launchable",
      });
    });

    it("une tâche quelconque de l'entreprise, ou créée depuis une autre source", async () => {
      expect(await refusal([target({ createdByAgent: null })])).toMatchObject({
        code: "task_not_launchable",
      });
      expect(
        await refusal([
          target({
            createdByAgent: { agentId: "agent-1", sourceTaskId: "autre", depth: 1, requestId: "r" },
          }),
        ]),
      ).toMatchObject({ code: "task_not_launchable" });
    });

    it("une tâche ni au backlog ni à faire", async () => {
      for (const status of ["in_progress", "review", "done"] as const) {
        expect(await refusal([target({ status })])).toMatchObject({
          code: "task_not_launchable",
        });
      }
    });

    it("une tâche déjà dans un workflow en cours", async () => {
      const world = await setup();
      await world.put({
        workflowRuns: [workflowRunFixture({ id: "run-x", taskId: "target", workflowId: "wf-1" })],
      });
      expect(await new StartWorkflowFromAgent(...world.deps).execute(request())).toMatchObject({
        status: "refused",
        code: "task_not_launchable",
      });
      expect(runs(world)).toHaveLength(1);
    });
  });

  describe("workflow refusé, la tâche reste intacte", () => {
    it("workflow absent : unknown_workflow", async () => {
      const world = await setup();
      expect(
        await new StartWorkflowFromAgent(...world.deps).execute(request({ workflowId: "ghost" })),
      ).toMatchObject({ status: "refused", code: "unknown_workflow" });
      expect(task(world, "target")).toMatchObject({ status: "backlog" });
    });

    it("workflow par défaut : workflow_not_launchable", async () => {
      const world = await setup();
      expect(
        await new StartWorkflowFromAgent(...world.deps).execute(
          request({ workflowId: "dev-reviewed-tested" }),
        ),
      ).toMatchObject({ status: "refused", code: "workflow_not_launchable" });
    });

    it("agent d'étape renvoyé : workflow_not_launchable", async () => {
      const world = await setup();
      await world.put({
        workflows: [
          {
            ...WORKFLOW,
            steps: WORKFLOW.steps.map((step) => ({ ...step, agentId: "disparu" })),
          },
        ],
      });
      expect(await new StartWorkflowFromAgent(...world.deps).execute(request())).toMatchObject({
        status: "refused",
        code: "workflow_not_launchable",
      });
      expect(task(world, "target")).toMatchObject({ status: "backlog", agentId: null });
      expect(runs(world)).toEqual([]);
    });
  });

  it("refuse le 6e lancement depuis une même tâche source", async () => {
    const targets = Array.from({ length: MAX_WORKFLOW_STARTS_PER_TASK + 1 }, (_, n) =>
      target({
        id: `t${n}`,
        createdByAgent: {
          agentId: "agent-1",
          sourceTaskId: "source",
          depth: 1,
          requestId: `rt${n}`,
        },
      }),
    );
    const world = await setup(targets);
    const useCase = new StartWorkflowFromAgent(...world.deps);
    for (let n = 0; n < MAX_WORKFLOW_STARTS_PER_TASK; n += 1) {
      const outcome = await useCase.execute(request({ taskId: `t${n}` }, { requestId: `r${n}` }));
      expect(outcome.status).toBe("done");
    }
    expect(
      await useCase.execute(
        request({ taskId: `t${MAX_WORKFLOW_STARTS_PER_TASK}` }, { requestId: "de-trop" }),
      ),
    ).toMatchObject({ status: "refused", code: "budget_exhausted" });
    expect(runs(world)).toHaveLength(MAX_WORKFLOW_STARTS_PER_TASK);
  });

  it("refuse une source introuvable (unavailable), inactive ou trop profonde", async () => {
    const world = await setup();
    const useCase = new StartWorkflowFromAgent(...world.deps);
    expect(await useCase.execute(request({}, { taskId: "absente" }))).toMatchObject({
      code: "unavailable",
    });
    expect(await useCase.execute(request({}, { attemptId: "autre" }))).toMatchObject({
      code: "source_inactive",
    });
    await world.put({
      tasks: [
        taskFixture({
          id: "source",
          status: "in_progress",
          attempt: { id: "attempt-1", claimedAt: 5 },
          createdByAgent: { agentId: "x", sourceTaskId: "y", depth: 2, requestId: "r0" },
        }),
      ],
    });
    expect(await useCase.execute(request())).toMatchObject({ code: "depth_exceeded" });
    expect(runs(world)).toEqual([]);
  });

  it("deux demandes concurrentes de même requestId ne lancent qu'une exécution", async () => {
    const world = await setup();
    const useCase = new StartWorkflowFromAgent(...world.deps);
    const [a, b] = await Promise.all([useCase.execute(request()), useCase.execute(request())]);
    expect(a).toEqual(b);
    expect(runs(world)).toHaveLength(1);
  });

  it("ordre des verrous : bureaux, agent de la première étape, tâche source puis tâche cible", async () => {
    const world = await setup();
    const log: string[] = [];
    await new StartWorkflowFromAgent(recordLocks(world.uow, log), world.ids, world.clock).execute(
      request(),
    );
    expect(log).toEqual([
      "office:office-1",
      "office:office-2",
      "agent:bob",
      "task:source",
      "task:target",
    ]);
  });
});
