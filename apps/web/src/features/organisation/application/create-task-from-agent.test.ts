import { describe, expect, it } from "vitest";
import {
  MAX_TASKS_CREATED_PER_TASK,
  MAX_WORKFLOW_STARTS_PER_TASK,
} from "@open-space/shared/domain";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { AgentTaskRequest } from "../domain/agent-task-creation";
import { recordLocks } from "../../../testing/lock-recorder";
import { CreateTaskFromAgent } from "./create-task-from-agent";

const request = (
  action: Partial<AgentTaskRequest["action"]> = {},
  override: Partial<AgentTaskRequest> = {},
): AgentTaskRequest => ({
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { kind: "create_task", title: "Relire", ...action },
  ...override,
});

const setup = async () => {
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
    tasks: [
      taskFixture({
        id: "source",
        title: "Préparer le lancement",
        status: "in_progress",
        attempt: { id: "attempt-1", claimedAt: 5 },
      }),
    ],
  });
  return world;
};

const created = (world: Awaited<ReturnType<typeof setup>>) =>
  world.uow.snapshot().tasks.filter((task) => task.id !== "source");

describe("CreateTaskFromAgent", () => {
  it("crée la tâche confiée à un agent et rend son identifiant et son statut", async () => {
    const world = await setup();
    const outcome = await new CreateTaskFromAgent(...world.deps).execute(
      request({ agentId: "bob" }),
    );
    expect(outcome).toEqual({
      status: "done",
      result: { kind: "create_task", taskId: "id-1", taskStatus: "todo", officeId: "office-2" },
    });
    expect(created(world)).toMatchObject([
      {
        id: "id-1",
        status: "todo",
        agentId: "bob",
        createdByAgent: {
          agentId: "agent-1",
          sourceTaskId: "source",
          depth: 1,
          requestId: "req-1",
        },
      },
    ]);
  });

  it("sans agent : backlog du bureau de la tâche source", async () => {
    const world = await setup();
    const outcome = await new CreateTaskFromAgent(...world.deps).execute(request());
    expect(outcome).toMatchObject({
      status: "done",
      result: { taskStatus: "backlog", officeId: "office-1" },
    });
  });

  it("journalise la création attribuée à l'agent source, et l'affectation", async () => {
    const world = await setup();
    await new CreateTaskFromAgent(...world.deps).execute(request({ agentId: "bob" }));
    const entries = world.uow.snapshot().activity;
    expect(entries.map((e) => e.kind)).toEqual(["task.created", "task.assigned"]);
    expect(entries[0]).toMatchObject({
      agentId: "agent-1",
      taskId: "id-1",
      officeId: "office-2",
    });
    expect(entries[0]?.message).toContain("Ada");
    expect(entries[0]?.message).toContain("Préparer le lancement");
  });

  it("est idempotent par requestId : une seule tâche, même résultat", async () => {
    const world = await setup();
    const useCase = new CreateTaskFromAgent(...world.deps);
    const first = await useCase.execute(request({ agentId: "bob" }));
    const second = await useCase.execute(request({ agentId: "bob" }));
    expect(second).toEqual(first);
    expect(created(world)).toHaveLength(1);
    expect(world.uow.snapshot().activity.filter((e) => e.kind === "task.created")).toHaveLength(1);
  });

  it("reste idempotent quand la tâche source n'est plus en cours", async () => {
    const world = await setup();
    const useCase = new CreateTaskFromAgent(...world.deps);
    const first = await useCase.execute(request());
    await world.put({ tasks: [taskFixture({ id: "source", status: "review" })] });
    expect(await useCase.execute(request())).toEqual(first);
    expect(created(world)).toHaveLength(1);
  });

  it("refuse un requestId déjà employé par une autre demande", async () => {
    const world = await setup();
    const useCase = new CreateTaskFromAgent(...world.deps);
    await useCase.execute(request());
    expect(await useCase.execute(request({}, { taskId: "autre" }))).toMatchObject({
      status: "refused",
      code: "invalid_action",
    });
  });

  it("refuse une tâche source inactive, sans rien créer", async () => {
    const world = await setup();
    const useCase = new CreateTaskFromAgent(...world.deps);
    expect(await useCase.execute(request({}, { taskId: "absente" }))).toMatchObject({
      status: "refused",
      code: "unavailable",
    });
    expect(await useCase.execute(request({}, { attemptId: "autre" }))).toMatchObject({
      status: "refused",
      code: "source_inactive",
    });
    expect(created(world)).toEqual([]);
  });

  it("refuse le CEO, un agent ou un bureau inconnus, un titre invalide, sans rien créer", async () => {
    const world = await setup();
    const useCase = new CreateTaskFromAgent(...world.deps);
    const code = async (
      action: Partial<AgentTaskRequest["action"]>,
      requestId: string,
    ): Promise<string | undefined> => {
      const outcome = await useCase.execute(request(action, { requestId }));
      return outcome.status === "refused" ? outcome.code : undefined;
    };
    expect(await code({ agentId: "ceo" }, "r1")).toBe("unknown_agent");
    expect(await code({ agentId: "ghost" }, "r2")).toBe("unknown_agent");
    expect(await code({ officeId: "ghost" }, "r3")).toBe("unknown_office");
    expect(await code({ title: " " }, "r4")).toBe("invalid_action");
    expect(created(world)).toEqual([]);
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("refuse la création de trop depuis une même tâche source, toutes tentatives confondues", async () => {
    const world = await setup();
    const useCase = new CreateTaskFromAgent(...world.deps);
    for (let i = 0; i < MAX_TASKS_CREATED_PER_TASK; i += 1) {
      const outcome = await useCase.execute(request({}, { requestId: `r${i}` }));
      expect(outcome.status).toBe("done");
    }
    expect(await useCase.execute(request({}, { requestId: "de-trop" }))).toMatchObject({
      status: "refused",
      code: "budget_exhausted",
    });
    expect(created(world)).toHaveLength(MAX_TASKS_CREATED_PER_TASK);
  });

  it("refuse une demande forgée depuis une tâche à la profondeur maximale", async () => {
    const world = await setup();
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
    expect(await new CreateTaskFromAgent(...world.deps).execute(request())).toMatchObject({
      status: "refused",
      code: "depth_exceeded",
    });
  });

  it("la tâche créée apparaît « À faire » et peut donc être répartie (agent libre)", async () => {
    const world = await setup();
    await new CreateTaskFromAgent(...world.deps).execute(request({ agentId: "bob" }));
    const todo = await world.uow.run((tx) => tx.tasks.list({ status: "todo" }));
    expect(todo.map((task) => task.agentId)).toEqual(["bob"]);
  });

  it("sans agent, avec un officeId explicite : backlog de CE bureau, pas de celui de la source", async () => {
    const world = await setup();
    const outcome = await new CreateTaskFromAgent(...world.deps).execute(
      request({ officeId: "office-2" }),
    );
    expect(outcome).toEqual({
      status: "done",
      result: { kind: "create_task", taskId: "id-1", taskStatus: "backlog", officeId: "office-2" },
    });
    expect(created(world)).toMatchObject([{ officeId: "office-2", agentId: null }]);
  });

  it("refuse le bureau du CEO comme bureau du backlog", async () => {
    const world = await setup();
    expect(
      await new CreateTaskFromAgent(...world.deps).execute(request({ officeId: "ceo-office" })),
    ).toMatchObject({ status: "refused", code: "unknown_office" });
    expect(created(world)).toEqual([]);
  });

  describe("ordre des verrous : bureau, agent, puis tâche (comme les autres cas d'usage)", () => {
    const locks = async (action: Partial<AgentTaskRequest["action"]>) => {
      const world = await setup();
      const log: string[] = [];
      await new CreateTaskFromAgent(recordLocks(world.uow, log), world.ids, world.clock).execute(
        request(action),
      );
      return log;
    };

    it("tâche confiée : bureau de la source, bureau de l'agent, agent, puis tâche source", async () => {
      expect(await locks({ agentId: "bob" })).toEqual([
        "office:office-1",
        "office:office-2",
        "agent:bob",
        "task:source",
      ]);
    });

    it("bureaux verrouillés par identifiant croissant, quel que soit celui de la source", async () => {
      const world = await setup();
      await world.put({
        offices: [officeFixture({ id: "a-office", name: "Achats", slot: { x: 3, y: 0 } })],
        agents: [agentFixture({ id: "zed", name: "Zed", officeId: "a-office" })],
      });
      const log: string[] = [];
      await new CreateTaskFromAgent(recordLocks(world.uow, log), world.ids, world.clock).execute(
        request({ agentId: "zed" }),
      );
      expect(log).toEqual(["office:a-office", "office:office-1", "agent:zed", "task:source"]);
    });

    it("backlog : bureau puis tâche source, aucun agent", async () => {
      expect(await locks({})).toEqual(["office:office-1", "task:source"]);
      expect(await locks({ officeId: "office-2" })).toEqual([
        "office:office-1",
        "office:office-2",
        "task:source",
      ]);
    });
  });
});

describe("CreateTaskFromAgent : avec un workflow (#213)", () => {
  /** Workflow de l'entreprise : « Rédiger » par Bob (bureau 2), puis « Relire » par Ada. */
  const BY_BOB_THEN_ADA = workflowFixture({
    id: "wf-1",
    name: "Rédiger puis relire",
    steps: workflowFixture().steps.map((step, index) => ({
      ...step,
      agentId: index === 0 ? "bob" : "agent-1",
    })),
  });
  const withWorkflow = async () => {
    const world = await setup();
    await world.put({ workflows: [BY_BOB_THEN_ADA] });
    return world;
  };
  const launch = (override: Partial<AgentTaskRequest["action"]> = {}) =>
    request({ workflowId: "wf-1", ...override });

  it("crée la tâche et la lance dans le workflow : « En cours » chez l'agent de la première étape", async () => {
    const world = await withWorkflow();
    const outcome = await new CreateTaskFromAgent(...world.deps).execute(launch());
    expect(outcome).toEqual({
      status: "done",
      result: {
        kind: "create_task",
        taskId: "id-1",
        taskStatus: "in_progress",
        officeId: "office-2",
        workflowRun: { runId: "id-2", workflowId: "wf-1", agentId: "bob" },
      },
    });
    expect(created(world)).toMatchObject([
      {
        id: "id-1",
        status: "in_progress",
        agentId: "bob",
        officeId: "office-2",
        createdByAgent: { agentId: "agent-1", sourceTaskId: "source", requestId: "req-1" },
      },
    ]);
    expect(world.uow.snapshot().workflowRuns).toMatchObject([
      {
        id: "id-2",
        taskId: "id-1",
        workflowId: "wf-1",
        status: "running",
        currentStepId: "write",
        startedByAgent: { agentId: "agent-1", sourceTaskId: "source", requestId: "req-1" },
      },
    ]);
  });

  it("journalise la création et le lancement, attribués à l'agent qui demande", async () => {
    const world = await withWorkflow();
    await new CreateTaskFromAgent(...world.deps).execute(launch());
    const entries = world.uow.snapshot().activity;
    expect(entries.map((entry) => entry.kind)).toEqual(["task.created", "workflow.started"]);
    expect(entries[1]).toMatchObject({ agentId: "agent-1", taskId: "id-1" });
    expect(entries[1]?.message).toContain("Rédiger puis relire");
    expect(entries[1]?.message).toContain("Ada");
  });

  it("tout ou rien : un workflow dont un agent a été renvoyé refuse le lancement et ne crée rien", async () => {
    const world = await setup();
    await world.put({
      workflows: [
        workflowFixture({
          id: "wf-1",
          steps: workflowFixture().steps.map((step) => ({ ...step, agentId: "disparu" })),
        }),
      ],
    });
    const outcome = await new CreateTaskFromAgent(...world.deps).execute(launch());
    expect(outcome).toMatchObject({ status: "refused", code: "workflow_not_launchable" });
    expect(created(world)).toEqual([]);
    expect(world.uow.snapshot().workflowRuns).toEqual([]);
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("workflow inconnu : unknown_workflow ; workflow par défaut : workflow_not_launchable", async () => {
    const world = await withWorkflow();
    const useCase = new CreateTaskFromAgent(...world.deps);
    expect(await useCase.execute(launch({ workflowId: "absent" }))).toMatchObject({
      status: "refused",
      code: "unknown_workflow",
    });
    expect(await useCase.execute(launch({ workflowId: "dev-reviewed-tested" }))).toMatchObject({
      status: "refused",
      code: "workflow_not_launchable",
    });
    expect(created(world)).toEqual([]);
  });

  it("refuse un agent ou un bureau en plus du workflow, sans rien créer", async () => {
    const world = await withWorkflow();
    const useCase = new CreateTaskFromAgent(...world.deps);
    expect(await useCase.execute(launch({ agentId: "bob" }))).toMatchObject({
      status: "refused",
      code: "invalid_action",
    });
    expect(await useCase.execute(launch({ officeId: "office-2" }))).toMatchObject({
      status: "refused",
      code: "invalid_action",
    });
    expect(created(world)).toEqual([]);
  });

  it("consomme aussi le budget de lancements : le 6e lancement est refusé sans rien créer", async () => {
    const world = await withWorkflow();
    const runs = Array.from({ length: MAX_WORKFLOW_STARTS_PER_TASK }, (_, n) => n);
    await world.put({
      tasks: runs.map((n) => taskFixture({ id: `old-${n}`, status: "review", agentId: null })),
      workflowRuns: runs.map((n) =>
        workflowRunFixture({
          id: `old-run-${n}`,
          taskId: `old-${n}`,
          workflowId: "wf-1",
          status: "completed",
          startedByAgent: { agentId: "agent-1", sourceTaskId: "source", requestId: `old-${n}` },
        }),
      ),
    });
    const outcome = await new CreateTaskFromAgent(...world.deps).execute(launch());
    expect(outcome).toMatchObject({ status: "refused", code: "budget_exhausted" });
    expect(created(world).filter((task) => !task.id.startsWith("old-"))).toEqual([]);
  });

  it("est idempotent par requestId : une seule tâche et une seule exécution, même résultat", async () => {
    const world = await withWorkflow();
    const useCase = new CreateTaskFromAgent(...world.deps);
    const first = await useCase.execute(launch());
    const second = await useCase.execute(launch());
    expect(second).toEqual(first);
    expect(created(world)).toHaveLength(1);
    expect(world.uow.snapshot().workflowRuns).toHaveLength(1);
    expect(world.uow.snapshot().activity.filter((e) => e.kind === "workflow.started")).toHaveLength(
      1,
    );
  });

  it("le rejeu rend le même résultat même quand le workflow a déjà avancé", async () => {
    const world = await withWorkflow();
    const useCase = new CreateTaskFromAgent(...world.deps);
    const first = await useCase.execute(launch());
    await world.uow.run(async (tx) => {
      const run = await tx.workflowRuns.get("id-2");
      if (!run) return;
      // La première étape (Bob) est terminée : l'exécution est chez l'agent suivant.
      const record = {
        stepId: "write",
        agentId: "bob",
        attemptId: "a1",
        startedAt: 1,
        finishedAt: 2,
        issue: "ok" as const,
        result: "Fait",
        resultTruncated: false,
        verdict: null,
        failure: null,
        launchedAt: 1,
      };
      await tx.workflowRuns.save({ ...run, currentStepId: "review", history: [record] });
    });
    expect(await useCase.execute(launch())).toEqual(first);
  });

  it("ordre des verrous : bureau de la source, bureau et agent de la première étape, puis tâche source", async () => {
    const world = await withWorkflow();
    const log: string[] = [];
    await new CreateTaskFromAgent(recordLocks(world.uow, log), world.ids, world.clock).execute(
      launch(),
    );
    expect(log).toEqual(["office:office-1", "office:office-2", "agent:bob", "task:source"]);
  });
});
