import { describe, expect, it } from "vitest";
import { MAX_WORKFLOWS_CREATED_PER_TASK } from "@open-space/shared/domain";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { recordLocks } from "../../../testing/lock-recorder";
import type { AgentWorkflowCreationRequest } from "../domain/agent-workflow-actions";
import { CreateWorkflowFromAgent } from "./create-workflow-from-agent";

const draft = (): AgentWorkflowCreationRequest["action"] => ({
  kind: "create_workflow",
  name: "Rédiger puis relire",
  description: "Un texte, une relecture.",
  startStepId: "write",
  maxLoops: 3,
  steps: [
    {
      id: "write",
      type: "work",
      title: "Rédiger",
      instructions: "Rédige le texte.",
      agentId: "bob",
      next: { kind: "step", stepId: "review" },
    },
    {
      id: "review",
      type: "check",
      title: "Relire",
      instructions: "Relis le texte.",
      agentId: "agent-1",
      onOk: { kind: "end" },
      onKo: { kind: "step", stepId: "write" },
    },
  ],
});

const request = (
  action: Partial<AgentWorkflowCreationRequest["action"]> = {},
  override: Partial<AgentWorkflowCreationRequest> = {},
): AgentWorkflowCreationRequest => ({
  requestId: "req-1",
  taskId: "source",
  attemptId: "attempt-1",
  agentId: "agent-1",
  action: { ...draft(), ...action },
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

const workflows = (world: Awaited<ReturnType<typeof setup>>) => world.uow.snapshot().workflows;

describe("CreateWorkflowFromAgent", () => {
  it("crée le workflow de l'entreprise avec la trace de l'agent et rend son identifiant", async () => {
    const world = await setup();
    const outcome = await new CreateWorkflowFromAgent(...world.deps).execute(request());
    expect(outcome).toEqual({
      status: "done",
      result: { kind: "create_workflow", workflowId: "id-1" },
    });
    expect(workflows(world)).toMatchObject([
      {
        id: "id-1",
        origin: "custom",
        name: "Rédiger puis relire",
        createdByAgent: { agentId: "agent-1", sourceTaskId: "source", requestId: "req-1" },
      },
    ]);
  });

  it("journalise la création attribuée à l'agent, avec le nom du workflow et la tâche source", async () => {
    const world = await setup();
    await new CreateWorkflowFromAgent(...world.deps).execute(request());
    const [entry] = world.uow.snapshot().activity;
    expect(entry).toMatchObject({
      kind: "workflow.created",
      agentId: "agent-1",
      taskId: "source",
      officeId: "office-1",
    });
    expect(entry?.message).toContain("Rédiger puis relire");
    expect(entry?.message).toContain("Ada");
    expect(entry?.message).toContain("Préparer le lancement");
  });

  it("est idempotent par requestId : un seul workflow, même résultat, une seule entrée", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    const first = await useCase.execute(request());
    const second = await useCase.execute(request());
    expect(second).toEqual(first);
    expect(workflows(world)).toHaveLength(1);
    expect(world.uow.snapshot().activity).toHaveLength(1);
  });

  it("reste idempotent quand la tâche source n'est plus en cours", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    const first = await useCase.execute(request());
    await world.put({ tasks: [taskFixture({ id: "source", status: "review" })] });
    expect(await useCase.execute(request())).toEqual(first);
    expect(workflows(world)).toHaveLength(1);
  });

  it("refuse un requestId déjà employé par une autre demande", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    await useCase.execute(request());
    expect(await useCase.execute(request({}, { taskId: "autre" }))).toMatchObject({
      status: "refused",
      code: "invalid_action",
    });
  });

  it("refuse un brouillon invalide avec le champ et le message du domaine, sans rien créer", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    const outcome = await useCase.execute(request({ maxLoops: 11 }));
    expect(outcome).toEqual({
      status: "refused",
      code: "invalid_action",
      message: "« maxLoops » : Le nombre maximal de tours doit être un entier entre 1 et 10.",
    });
    expect(workflows(world)).toEqual([]);
    expect(world.uow.snapshot().activity).toEqual([]);
  });

  it("refuse le CEO ou un agent inconnu comme agent d'étape", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    for (const agentId of ["ceo", "ghost"]) {
      const steps = draft().steps.map((step, index) => (index === 0 ? { ...step, agentId } : step));
      const outcome = await useCase.execute(request({ steps }, { requestId: `r-${agentId}` }));
      expect(outcome).toMatchObject({ status: "refused", code: "invalid_action" });
    }
    expect(workflows(world)).toEqual([]);
  });

  it("refuse un caractère de contrôle dans un titre d'étape", async () => {
    const world = await setup();
    const steps = draft().steps.map((step, index) =>
      index === 0 ? { ...step, title: "Titre\u202etxet" } : step,
    );
    expect(
      await new CreateWorkflowFromAgent(...world.deps).execute(request({ steps })),
    ).toMatchObject({
      status: "refused",
      code: "invalid_action",
      message: expect.stringMatching(/^« steps\.0\.title » : /),
    });
  });

  it("refuse une tâche source introuvable (unavailable) ou inactive (source_inactive)", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    expect(await useCase.execute(request({}, { taskId: "absente" }))).toMatchObject({
      status: "refused",
      code: "unavailable",
    });
    expect(await useCase.execute(request({}, { attemptId: "autre" }))).toMatchObject({
      status: "refused",
      code: "source_inactive",
    });
    expect(workflows(world)).toEqual([]);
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
    expect(await new CreateWorkflowFromAgent(...world.deps).execute(request())).toMatchObject({
      status: "refused",
      code: "depth_exceeded",
    });
  });

  it("refuse le 3e workflow depuis une même tâche source ; les refus n'usent pas le budget", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    // Trois brouillons invalides n'entament pas le budget.
    for (let n = 0; n < 3; n += 1) {
      await useCase.execute(request({ maxLoops: 0 }, { requestId: `bad-${n}` }));
    }
    for (let n = 0; n < MAX_WORKFLOWS_CREATED_PER_TASK; n += 1) {
      const outcome = await useCase.execute(request({}, { requestId: `r${n}` }));
      expect(outcome.status).toBe("done");
    }
    expect(await useCase.execute(request({}, { requestId: "de-trop" }))).toMatchObject({
      status: "refused",
      code: "budget_exhausted",
    });
    expect(workflows(world)).toHaveLength(MAX_WORKFLOWS_CREATED_PER_TASK);
  });

  it("deux demandes concurrentes de même requestId ne créent qu'un workflow", async () => {
    const world = await setup();
    const useCase = new CreateWorkflowFromAgent(...world.deps);
    const [a, b] = await Promise.all([useCase.execute(request()), useCase.execute(request())]);
    expect(a).toEqual(b);
    expect(workflows(world)).toHaveLength(1);
  });

  it("ordre des verrous : bureaux, agents des étapes, puis tâche source", async () => {
    const world = await setup();
    const log: string[] = [];
    await new CreateWorkflowFromAgent(recordLocks(world.uow, log), world.ids, world.clock).execute(
      request(),
    );
    expect(log).toEqual([
      "office:office-1",
      "office:office-2",
      "agent:agent-1",
      "agent:bob",
      "task:source",
    ]);
  });
});
