import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import { createRoutine } from "../domain/routine";
import { AnswerTaskQuestion } from "./answer-task-question";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { ListCeoTeam } from "./list-ceo-team";
import { ListPendingQuestions } from "./list-pending-questions";
import { ListRoutines } from "./list-routines";
import { ReconcileRunningTasks } from "./reconcile-running-tasks";
import { StartWorkflowRun } from "./start-workflow-run";
import { StopWorkflowRun } from "./stop-workflow-run";

const setup = async (tasks = [taskFixture()]) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [officeFixture({ workingDirectory: "projet" })],
    agents: [agentFixture(), agentFixture({ id: "agent-2", name: "Bob" })],
    tasks,
  });
  const claim = async () => {
    const claimed = await new ClaimTasksForDispatch(...world.deps).execute(5);
    if (!claimed.ok) throw new Error(claimed.error.message);
    return claimed.value;
  };
  const ask = async (question = "Quelle base ?") => {
    const [assignment] = await claim();
    if (!assignment) throw new Error("aucune tâche répartie");
    const ref = {
      taskId: assignment.taskId,
      agentId: assignment.agent.id,
      attemptId: assignment.attemptId,
    };
    const apply = new ApplyTaskLifecycleEvent(...world.deps);
    await apply.execute({ type: "started", ...ref });
    const applied = await apply.execute({ type: "question", ...ref, question });
    expect(applied).toEqual({ ok: true, value: { outcome: "applied" } });
    return ref;
  };
  const answer = (attemptId: string, text = "Postgres.") =>
    new AnswerTaskQuestion(...world.deps).execute("task-1", { attemptId, answer: text });
  const task = () => world.uow.snapshot().tasks.find((t) => t.id === "task-1")!;
  return { world, claim, ask, answer, task };
};

describe("question puis réponse, de bout en bout (#327, #260)", () => {
  it("la question suspend la tâche : ni relance, ni perte, même des heures plus tard", async () => {
    const { world, claim, ask, task } = await setup();
    await ask();
    world.clock.advance(6 * 3_600_000);
    expect(await claim()).toEqual([]);
    expect(await new ReconcileRunningTasks(...world.deps).execute({ alive: [] })).toEqual({
      ok: true,
      value: { lost: [] },
    });
    expect(task()).toMatchObject({
      status: "in_progress",
      failure: null,
      pendingQuestion: { text: "Quelle base ?" },
    });
  });

  it("l'agent reste disponible pour ses autres tâches et pour le CEO", async () => {
    const { world, claim, ask } = await setup([
      taskFixture(),
      taskFixture({ id: "task-2", createdAt: 2 }),
    ]);
    await ask();
    const team = await new ListCeoTeam(world.uow, world.clock).execute();
    expect(team).toMatchObject({ value: [{ agentId: "agent-1", busy: false }, {}] });
    expect((await claim()).map((a) => a.taskId)).toEqual(["task-2"]);
  });

  it("la réponse relance la tâche avec la question et la réponse, et le journal les garde", async () => {
    const { world, claim, ask, answer, task } = await setup();
    const { attemptId } = await ask();
    expect(await answer(attemptId)).toMatchObject({ ok: true, value: { status: "todo" } });
    const [again] = await claim();
    expect(again?.attemptId).not.toBe(attemptId);
    expect(again?.prompt).toContain("Question : Quelle base ?");
    expect(again?.prompt).toContain("Postgres.");
    expect(task().pendingQuestion).toBeNull();
    expect(
      world.uow
        .snapshot()
        .activity.filter((e) => ["task.question", "task.answered"].includes(e.kind))
        .map((e) => [e.kind, e.agentId, e.message]),
    ).toEqual([
      ["task.question", "agent-1", "Question posée : Écrire (Quelle base ?)"],
      ["task.answered", "agent-1", "Réponse envoyée : Écrire (Postgres.)"],
    ]);
  });

  it("deux réponses simultanées : une acceptée, une refusée, une seule relance", async () => {
    const { world, claim, ask, answer, task } = await setup();
    const { attemptId } = await ask();
    const results = await Promise.all([answer(attemptId, "A"), answer(attemptId, "B")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: { code: "question_not_pending" } });
    expect(task().exchanges).toHaveLength(1);
    expect(world.uow.snapshot().activity.filter((e) => e.kind === "task.answered")).toHaveLength(1);
    expect(await claim()).toHaveLength(1);
  });

  it("une réponse écrite pour une question précédente ne répond pas à la nouvelle", async () => {
    const { ask, answer, task } = await setup();
    const first = await ask("Première ?");
    await answer(first.attemptId);
    await ask("Seconde ?");
    expect(await answer(first.attemptId, "Trop tard")).toMatchObject({
      error: { code: "question_not_pending" },
    });
    expect(task().pendingQuestion?.text).toBe("Seconde ?");
  });

  it("réponse vide ou tâche inconnue : rien n'est écrit", async () => {
    const { world, ask, answer, task } = await setup();
    const { attemptId } = await ask();
    expect(await answer(attemptId, " ")).toMatchObject({
      error: { code: "invalid", field: "answer" },
    });
    expect(task().pendingQuestion).not.toBeNull();
    expect(
      await new AnswerTaskQuestion(...world.deps).execute("absente", { attemptId, answer: "x" }),
    ).toMatchObject({ error: { code: "not_found" } });
  });

  it("écrit sous le verrou de la tâche", async () => {
    const { world, ask } = await setup();
    const { attemptId } = await ask();
    const locks: string[] = [];
    await new AnswerTaskQuestion(recordLocks(world.uow, locks), world.ids, world.clock).execute(
      "task-1",
      { attemptId, answer: "Oui" },
    );
    expect(locks).toEqual(["task:task-1"]);
  });
});

describe("question pendant une étape de workflow", () => {
  const withWorkflow = async () => {
    const s = await setup([taskFixture({ status: "backlog", agentId: null })]);
    const workflow = workflowFixture();
    await s.world.put({
      workflows: [
        {
          ...workflow,
          steps: workflow.steps.map((step) => ({ ...step, agentId: "agent-1" })),
        },
      ],
    });
    const started = await new StartWorkflowRun(...s.world.deps).execute("task-1", {
      workflowId: workflow.id,
    });
    if (!started.ok) throw new Error(started.error.message);
    return s;
  };

  it("l'étape attend la réponse sans mettre le workflow en pause, puis repart avec elle", async () => {
    const { world, claim, ask, answer, task } = await withWorkflow();
    const { attemptId } = await ask();
    expect(await claim()).toEqual([]);
    expect(world.uow.snapshot().workflowRuns[0]).toMatchObject({
      status: "running",
      currentAttemptId: null,
    });
    expect(await answer(attemptId)).toMatchObject({ value: { status: "in_progress" } });
    const [again] = await claim();
    expect(again?.prompt).toContain("Postgres.");
    expect(again?.stepKind).toBe("work");
    expect(task().pendingQuestion).toBeNull();
  });

  it("arrêter le workflow abandonne la question", async () => {
    const { world, ask, task } = await withWorkflow();
    await ask();
    expect(await new StopWorkflowRun(...world.deps).execute("task-1")).toMatchObject({ ok: true });
    expect(task()).toMatchObject({ status: "review", pendingQuestion: null });
  });
});

describe("ListPendingQuestions (#262)", () => {
  it("les questions ouvertes, la plus ancienne d'abord, avec leur agent et leur tâche", async () => {
    const { world, ask } = await setup([
      taskFixture({ title: "Récente", id: "task-1", status: "backlog", agentId: null }),
      taskFixture({
        id: "task-3",
        title: "Ancienne",
        agentId: "agent-2",
        status: "in_progress",
        pendingQuestion: { text: "Quelle couleur ?", askedAt: 5, attemptId: "att-5" },
      }),
      taskFixture({ id: "task-2", title: "Écrire", createdAt: 0 }),
    ]);
    await ask();
    expect(await new ListPendingQuestions(world.uow).execute()).toEqual({
      ok: true,
      value: [
        {
          taskId: "task-3",
          taskTitle: "Ancienne",
          agentId: "agent-2",
          agentName: "Bob",
          question: "Quelle couleur ?",
          askedAt: 5,
        },
        expect.objectContaining({ taskId: "task-2", agentId: "agent-1" }),
      ],
    });
  });

  it("aucune question : liste vide", async () => {
    const { world } = await setup();
    expect(await new ListPendingQuestions(world.uow).execute()).toEqual({ ok: true, value: [] });
  });
});

describe("routine dont l'exécution attend une réponse (#327)", () => {
  it("n'est pas finie : l'échéance suivante est sautée avec son propre motif, et c'est visible", async () => {
    const { world, claim } = await setup([]);
    const at = Date.UTC(2025, 0, 1, 12);
    const monday = Date.UTC(2025, 0, 6, 7);
    world.clock.advance(at - world.clock.now());
    const routine = createRoutine(
      { id: "routine-1", now: at },
      {
        title: "Rapport",
        description: "",
        officeId: "office-1",
        assignee: { kind: "agent", agentId: "agent-1" },
        schedule: { kind: "weekly", days: [1], time: { hour: 8, minute: 0 } },
        timeZone: "Europe/Paris",
      },
    );
    if (!routine.ok) throw new Error(routine.error.message);
    await world.put({ routines: [routine.value] });
    world.clock.advance(monday - at);
    const [assignment] = await claim();
    const ref = {
      taskId: assignment!.taskId,
      agentId: "agent-1",
      attemptId: assignment!.attemptId,
    };
    await new ApplyTaskLifecycleEvent(...world.deps).execute({
      type: "question",
      ...ref,
      question: "Quelle période ?",
    });
    const listed = await new ListRoutines(world.uow, world.clock).execute();
    expect(listed).toMatchObject({ value: [{ lastResult: { kind: "waiting_answer" } }] });

    world.clock.advance(7 * 24 * 3_600_000);
    expect(await claim()).toEqual([]);
    expect(world.uow.snapshot().routineSkips).toMatchObject([
      { reason: "previous_question", missedCount: 1 },
    ]);
  });
});
