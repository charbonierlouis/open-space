import type { StepVerdict } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  agentFixture,
  agentGroupFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { TaskAssignment } from "../domain/dispatch";
import { DISPATCH_LEASE_MS } from "../domain/task";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import type { WorkflowStep } from "../domain/workflow";
import { AnswerTaskQuestion } from "./answer-task-question";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { CreateRoutine } from "./create-routine";
import { DeleteAgentGroup } from "./delete-agent-group";
import { ReconcileRunningTasks } from "./reconcile-running-tasks";
import { RetryWorkflowRun } from "./retry-workflow-run";
import { RunRoutineNow } from "./run-routine-now";
import { StartWorkflowFromAgent } from "./start-workflow-from-agent";
import { StartWorkflowRun } from "./start-workflow-run";
import { UpdateAgentGroup } from "./update-agent-group";

const OK: StepVerdict = { outcome: "ok", comment: "Bon.", missing: false };
const KO: StepVerdict = { outcome: "ko", comment: "À revoir.", missing: false };

const NO_USAGE = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 0,
  numTurns: 0,
};

/** Étapes de la fixture (écrire → relire ⇄ corriger), chacune confiée à un agent ou à un groupe. */
type Holder = { agentId: string } | { groupId: string };
const steps = (write: Holder, review: Holder, fix: Holder = write): WorkflowStep[] =>
  workflowFixture().steps.map((step, index) => ({
    ...step,
    agentId: null,
    ...[write, review, fix][index],
  }));
const DEVS = { groupId: "devs" };
const QA = { groupId: "qa" };

/** Bureau 1 : a et b (groupe devs), solo ; bureau 2 : t1 et t2 (groupe qa). */
const setup = async (flow = steps(DEVS, QA)) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [
      officeFixture({ id: "office-1", workingDirectory: "dev" }),
      officeFixture({ id: "office-2", workingDirectory: "qa", slot: { x: 1, y: 0 } }),
    ],
    agents: [
      ...["a", "b", "solo"].map((id) => agentFixture({ id, name: id, officeId: "office-1" })),
      ...["t1", "t2"].map((id) => agentFixture({ id, name: id, officeId: "office-2" })),
    ],
    groups: [
      agentGroupFixture({ id: "devs", name: "Développeurs", memberIds: ["a", "b"] }),
      agentGroupFixture({
        id: "qa",
        name: "Testeurs",
        officeId: "office-2",
        memberIds: ["t1", "t2"],
      }),
    ],
    workflows: [workflowFixture({ id: "wf", steps: flow })],
    tasks: [taskFixture({ id: "task", title: "Panier", agentId: null, status: "backlog" })],
  });
  const start = () => new StartWorkflowRun(...world.deps).execute("task", { workflowId: "wf" });
  const claim = async (capacity = 9): Promise<TaskAssignment[]> => {
    const claimed = await new ClaimTasksForDispatch(...world.deps).execute(capacity);
    if (!claimed.ok) throw new Error(claimed.error.message);
    return claimed.value;
  };
  const apply = (event: TaskLifecycleEvent) =>
    new ApplyTaskLifecycleEvent(...world.deps).execute(event);
  const ref = (assignment: TaskAssignment) => ({
    taskId: assignment.taskId,
    agentId: assignment.agent.id,
    attemptId: assignment.attemptId,
  });
  const complete = (assignment: TaskAssignment, verdict?: StepVerdict) =>
    apply({
      type: "completed",
      ...ref(assignment),
      result: "Fait",
      resultTruncated: false,
      usage: NO_USAGE,
      ...(verdict && { verdict }),
    });
  /** Réserve l'étape de la tâche du workflow. */
  const take = async () => {
    const assignment = (await claim()).find((candidate) => candidate.taskId === "task");
    if (!assignment) throw new Error("Aucune étape à lancer.");
    return assignment;
  };
  /** Une étape complète ; renvoie l'agent qui l'a tenue. */
  const step = async (verdict?: StepVerdict) => {
    const assignment = await take();
    await complete(assignment, verdict);
    return assignment.agent.id;
  };
  /** Occupe un agent avec une tâche déjà en cours. */
  const occupy = (...agentIds: string[]) =>
    world.put({
      tasks: agentIds.map((agentId) =>
        taskFixture({
          id: `busy-${agentId}`,
          status: "in_progress",
          agentId,
          officeId: agentId.startsWith("t") ? "office-2" : "office-1",
          attempt: { id: `x-${agentId}`, claimedAt: 1 },
        }),
      ),
    });
  const free = (agentId: string) => world.uow.run((tx) => tx.tasks.delete(`busy-${agentId}`));
  const members = (groupId: string, memberIds: string[]) =>
    new UpdateAgentGroup(world.uow, world.clock).execute(groupId, { memberIds });
  const task = () => world.uow.snapshot().tasks.find((candidate) => candidate.id === "task")!;
  const run = () => world.uow.snapshot().workflowRuns.at(-1)!;
  const retry = () => new RetryWorkflowRun(...world.deps).execute("task");
  return {
    world,
    start,
    claim,
    apply,
    ref,
    complete,
    take,
    step,
    occupy,
    free,
    members,
    task,
    run,
    retry,
  };
};
type Setup = Awaited<ReturnType<typeof setup>>;

describe("étape confiée à un groupe : l'agent est choisi quand elle démarre (#417)", () => {
  it("au lancement, la tâche est « En cours », chez le groupe, sans agent", async () => {
    const s = await setup();
    expect(await s.start()).toMatchObject({ ok: true });
    expect(s.task()).toMatchObject({
      status: "in_progress",
      agentId: null,
      groupId: "devs",
      officeId: "office-1",
      attempt: null,
    });
    expect(s.run()).toMatchObject({ status: "running", currentAttemptId: null, history: [] });
  });

  it("a est libre au lancement mais occupé au départ : b la prend, et l'historique le dit", async () => {
    const s = await setup();
    await s.start();
    await s.occupy("a");
    const assignment = await s.take();
    expect(assignment).toMatchObject({ agent: { id: "b" }, workingDirectory: "dev" });
    expect(s.task()).toMatchObject({ status: "in_progress", agentId: "b", groupId: "devs" });
    expect(s.run().history).toMatchObject([{ stepId: "write", agentId: "b", issue: "running" }]);
  });

  it("tous occupés : rien ne part ni n'échoue ; le premier qui se libère la prend", async () => {
    const s = await setup();
    await s.start();
    await s.occupy("a", "b");
    expect(await s.claim()).toEqual([]);
    expect(await s.claim()).toEqual([]);
    expect(s.run()).toMatchObject({ status: "running", history: [] });
    expect(s.task()).toMatchObject({ agentId: null, groupId: "devs" });
    await s.free("b");
    expect((await s.take()).agent.id).toBe("b");
  });

  it("une étape réservée n'est pas envoyée deux fois, et son agent n'est plus libre", async () => {
    const s = await setup();
    await s.start();
    await s.take();
    await s.world.put({ tasks: [taskFixture({ id: "autre", status: "todo", agentId: "a" })] });
    expect(await s.claim()).toEqual([]);
  });

  it("d'un groupe à l'autre : la tâche change de bureau et n'a de nouveau plus d'agent", async () => {
    const s = await setup();
    await s.start();
    expect(await s.step()).toBe("a");
    expect(s.task()).toMatchObject({
      status: "in_progress",
      agentId: null,
      groupId: "qa",
      officeId: "office-2",
    });
    expect(await s.step(OK)).toBe("t1");
    expect(s.task()).toMatchObject({ status: "review", agentId: "t1", result: "Fait" });
  });

  it("agent puis groupe puis agent : le groupe ne reste pas sur l'étape d'un agent", async () => {
    const s = await setup(steps({ agentId: "solo" }, QA));
    await s.start();
    expect(s.task()).toMatchObject({ agentId: "solo", groupId: null });
    await s.step();
    expect(s.task()).toMatchObject({ agentId: null, groupId: "qa" });
    await s.step(KO);
    expect(s.task()).toMatchObject({ agentId: "solo", groupId: null, officeId: "office-1" });
  });

  it("un membre retiré pendant sa session la termine", async () => {
    const s = await setup();
    await s.start();
    const assignment = await s.take();
    await s.members("devs", ["b"]);
    expect(await s.complete(assignment)).toEqual({ ok: true, value: { outcome: "applied" } });
    expect(s.run().currentStepId).toBe("review");
  });
});

describe("boucle de correction (#417)", () => {
  const untilSecondReview = async (s: Setup) => {
    await s.start();
    await s.step();
    await s.occupy("t1");
    expect(await s.step(KO)).toBe("t2");
    await s.free("t1");
    await s.step();
  };

  it("au tour suivant, l'étape revient à l'agent qui l'avait tenue, quitte à l'attendre", async () => {
    const s = await setup();
    await untilSecondReview(s);
    expect(s.task()).toMatchObject({ agentId: "t2", groupId: "qa" });
    await s.occupy("t2");
    expect(await s.claim()).toEqual([]);
    await s.free("t2");
    expect((await s.take()).agent.id).toBe("t2");
  });

  it("il n'est plus dans le groupe : un autre membre la prend", async () => {
    const s = await setup();
    await untilSecondReview(s);
    await s.members("qa", ["t1"]);
    expect((await s.take()).agent.id).toBe("t1");
  });

  it("retiré du groupe avant le retour à l'étape : tout le groupe peut la prendre", async () => {
    const s = await setup();
    await s.start();
    await s.step();
    expect(await s.step(KO)).toBe("t1");
    await s.members("qa", ["t2"]);
    await s.step();
    expect(s.task()).toMatchObject({ agentId: null, groupId: "qa" });
    expect((await s.take()).agent.id).toBe("t2");
  });
});

describe("contrôle par le même groupe que le travail (#417)", () => {
  it("un autre membre libre passe avant l'auteur", async () => {
    const s = await setup(steps(DEVS, DEVS));
    await s.start();
    expect(await s.step()).toBe("a");
    expect((await s.take()).agent.id).toBe("b");
  });

  it("personne d'autre n'est libre : l'auteur contrôle, sans attendre", async () => {
    const s = await setup(steps(DEVS, DEVS));
    await s.start();
    expect(await s.step()).toBe("a");
    await s.occupy("b");
    expect((await s.take()).agent.id).toBe("a");
  });
});

describe("groupe vide ou supprimé (#417)", () => {
  it("lancement refusé, l'étape et le groupe désignés, rien d'écrit", async () => {
    const s = await setup();
    await s.members("qa", []);
    const before = s.world.uow.snapshot();
    expect(await s.start()).toMatchObject({
      ok: false,
      error: {
        code: "invalid",
        field: "steps.1.agentId",
        message:
          "Étape « Relire » : le groupe « Testeurs » est vide. Ajoutez-lui un agent ou choisissez un autre destinataire.",
      },
    });
    expect(s.world.uow.snapshot()).toEqual(before);
    await new DeleteAgentGroup(s.world.uow).execute("qa");
    expect(await s.start()).toMatchObject({
      ok: false,
      error: {
        field: "steps.1.agentId",
        message: "Groupe supprimé : choisissez un autre destinataire pour l'étape « Relire ».",
      },
    });
  });

  it("vidé avant l'étape suivante : pause avec motif ; un agent ajouté, « Relancer » repart", async () => {
    const s = await setup();
    await s.start();
    await s.members("qa", []);
    await s.step();
    const message =
      "Le groupe « Testeurs » est vide. Ajoutez un agent à ce groupe, puis relancez l'étape « Relire ».";
    expect(s.run()).toMatchObject({ status: "paused", pauseMessage: message });
    expect(s.world.uow.snapshot().activity.map((entry) => entry.kind)).toContain("workflow.paused");
    expect(await s.retry()).toMatchObject({ ok: false, error: { message } });
    expect(s.run().status).toBe("paused");
    await s.members("qa", ["t2"]);
    expect(await s.retry()).toMatchObject({ ok: true, value: { status: "running" } });
    expect(s.task()).toMatchObject({ agentId: null, groupId: "qa", officeId: "office-2" });
    expect((await s.take()).agent.id).toBe("t2");
  });

  it("vidé pendant l'attente : la répartition met en pause, jamais une attente silencieuse", async () => {
    const s = await setup();
    await s.start();
    await s.members("devs", []);
    expect(await s.claim()).toEqual([]);
    expect(s.run()).toMatchObject({
      status: "paused",
      pauseMessage: expect.stringContaining("Le groupe « Développeurs » est vide."),
    });
  });

  it("supprimé avant l'étape suivante : pause avec motif", async () => {
    const s = await setup();
    await s.start();
    expect(await new DeleteAgentGroup(s.world.uow).execute("qa")).toMatchObject({ ok: true });
    await s.step();
    expect(s.run()).toMatchObject({
      status: "paused",
      pauseMessage: "Le groupe de l'étape « Relire » a été supprimé : arrêtez le workflow.",
    });
    expect(await s.retry()).toMatchObject({ ok: false });
  });

  it("le groupe de l'étape en cours ne peut pas être supprimé", async () => {
    const s = await setup();
    await s.start();
    expect(await new DeleteAgentGroup(s.world.uow).execute("devs")).toMatchObject({
      ok: false,
      error: { code: "group_has_open_tasks" },
    });
  });
});

describe("échec, relance, question et limite d'utilisation (#417)", () => {
  it("échec : pause ; « Relancer » rend l'étape au groupe", async () => {
    const s = await setup();
    await s.start();
    const assignment = await s.take();
    await s.apply({
      type: "failed",
      ...s.ref(assignment),
      reason: "max_turns",
      message: "Trop long.",
      usage: null,
    });
    expect(s.run()).toMatchObject({ status: "paused", pauseMessage: "Trop long." });
    await s.retry();
    expect(s.task()).toMatchObject({ agentId: null, groupId: "devs" });
    await s.occupy("a");
    expect((await s.take()).agent.id).toBe("b");
    expect(s.run().history.map((record) => [record.agentId, record.issue])).toEqual([
      ["a", "failed"],
      ["b", "running"],
    ]);
  });

  it("limite d'utilisation : l'étape retourne au groupe sans mettre le workflow en pause", async () => {
    const s = await setup();
    await s.start();
    const assignment = await s.take();
    await s.apply({
      type: "failed",
      ...s.ref(assignment),
      reason: "usage_limit",
      message: "Limite.",
      usage: null,
    });
    expect(s.run()).toMatchObject({ status: "running", currentAttemptId: null, history: [] });
    expect(s.task()).toMatchObject({ agentId: null, groupId: "devs" });
  });

  it("réservation jamais démarrée : à son expiration, un autre membre peut la prendre", async () => {
    const s = await setup();
    await s.start();
    await s.take();
    s.world.clock.advance(DISPATCH_LEASE_MS + 1);
    await new ReconcileRunningTasks(...s.world.deps).execute({ alive: [] });
    expect(s.task()).toMatchObject({ agentId: null, groupId: "devs", attempt: null });
    await s.occupy("a");
    expect((await s.take()).agent.id).toBe("b");
  });

  it("répartition (#465) : la réservation expirée est reprise par un autre membre", async () => {
    const s = await setup();
    await s.start();
    await s.take();
    s.world.clock.advance(DISPATCH_LEASE_MS);
    await s.occupy("a");
    const claimed = await new ClaimTasksForDispatch(...s.world.deps).execute(5, []);
    expect(claimed).toMatchObject({ ok: true, value: [{ agent: { id: "b" } }] });
    expect(s.task()).toMatchObject({ agentId: "b", groupId: "devs" });
  });

  it("question : la réponse revient à l'agent qui l'a posée", async () => {
    const s = await setup();
    await s.start();
    await s.occupy("a");
    const assignment = await s.take();
    await s.free("a");
    await s.apply({ type: "started", ...s.ref(assignment) });
    await s.apply({ type: "question", ...s.ref(assignment), question: "Quelle couleur ?" });
    expect(await s.claim()).toEqual([]);
    await new AnswerTaskQuestion(...s.world.deps).execute("task", {
      attemptId: assignment.attemptId,
      answer: "Bleu",
    });
    expect((await s.take()).agent.id).toBe("b");
  });
});

describe("lancements par une routine ou par un agent (#417)", () => {
  it("routine : même comportement, l'agent est choisi au départ de l'étape", async () => {
    const s = await setup();
    const routine = await new CreateRoutine(...s.world.deps).execute({
      title: "Hebdo",
      description: "",
      assignee: { kind: "workflow", workflowId: "wf" },
      officeId: "office-1",
      timeZone: "Europe/Paris",
      schedule: { kind: "daily", time: { hour: 8, minute: 0 } },
    });
    if (!routine.ok) throw new Error(routine.error.message);
    const launched = await new RunRoutineNow(...s.world.deps).execute(routine.value.id);
    expect(launched).toMatchObject({
      ok: true,
      value: { status: "in_progress", agentId: null, groupId: "devs" },
    });
    await s.occupy("a");
    expect((await s.claim()).map((assignment) => assignment.agent.id)).toEqual(["b"]);
  });

  it("routine : un groupe supprimé est à réparer dès l'enregistrement", async () => {
    const s = await setup();
    await new DeleteAgentGroup(s.world.uow).execute("qa");
    const routine = await new CreateRoutine(...s.world.deps).execute({
      title: "Hebdo",
      description: "",
      assignee: { kind: "workflow", workflowId: "wf" },
      officeId: "office-1",
      timeZone: "Europe/Paris",
      schedule: { kind: "daily", time: { hour: 8, minute: 0 } },
    });
    expect(routine).toMatchObject({ ok: false, error: { field: "assignee" } });
  });

  it("agent : le lancement est accepté, avec le membre qui passerait en premier", async () => {
    const s = await setup();
    await s.world.put({
      tasks: [
        taskFixture({
          id: "source",
          status: "in_progress",
          agentId: "solo",
          attempt: { id: "x", claimedAt: 5 },
        }),
        taskFixture({
          id: "cible",
          status: "backlog",
          agentId: null,
          createdByAgent: { agentId: "solo", sourceTaskId: "source", depth: 1, requestId: "r" },
        }),
      ],
    });
    const request = {
      requestId: "req",
      taskId: "source",
      attemptId: "x",
      agentId: "solo",
      action: { kind: "start_workflow", workflowId: "wf", taskId: "cible" },
    } as const;
    const launch = () => new StartWorkflowFromAgent(...s.world.deps).execute(request);
    const outcome = await launch();
    expect(outcome).toMatchObject({ status: "done", result: { agentId: "a" } });
    expect(await launch()).toEqual(outcome);
  });
});

describe("workflows sans groupe (#417)", () => {
  it("mêmes étapes enregistrées, même agent dès le lancement", async () => {
    const flow = workflowFixture().steps.map((step) => ({ ...step, agentId: "solo" }));
    const s = await setup(flow);
    await s.start();
    expect(s.run().steps).toEqual(flow);
    expect(s.task()).toMatchObject({ agentId: "solo", groupId: null });
    expect(await s.step()).toBe("solo");
    expect(await s.step(OK)).toBe("solo");
    expect(s.task()).toMatchObject({ status: "review", agentId: "solo", groupId: null });
  });
});
