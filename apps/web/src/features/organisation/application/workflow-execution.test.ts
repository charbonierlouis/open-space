import type { StepVerdict } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  agentFixture,
  officeFixture,
  taskFixture,
  toolFixture,
  workflowFixture,
} from "../../../testing/organisation-fixtures";
import { recordLocks } from "../../../testing/lock-recorder";
import { createOrganisationWorld } from "../../../testing/organisation-world";
import type { TaskAssignment } from "../domain/dispatch";
import { DISPATCH_LEASE_MS, LOST_SESSION_MESSAGE, RECONCILE_GRACE_MS } from "../domain/task";
import type { TaskLifecycleEvent } from "../domain/task-lifecycle";
import { findDefaultWorkflow } from "../domain/default-workflows";
import type { Workflow } from "../domain/workflow";
import { TOO_MANY_LOOPS_MESSAGE } from "../domain/workflow-run";
import { ApplyTaskLifecycleEvent } from "./apply-task-lifecycle-event";
import { ChangeTaskStatus } from "./change-task-status";
import { ClaimTasksForDispatch } from "./claim-tasks-for-dispatch";
import { GetWorkflowRun } from "./get-workflow-run";
import { ReconcileRunningTasks } from "./reconcile-running-tasks";
import { RetryWorkflowRun } from "./retry-workflow-run";
import { StartWorkflowRun } from "./start-workflow-run";
import { StopWorkflowRun } from "./stop-workflow-run";

const USAGE = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.1,
  durationMs: 10,
  numTurns: 1,
};
const OK: StepVerdict = { outcome: "ok", comment: "Bon.", missing: false };
const KO = (comment: string): StepVerdict => ({ outcome: "ko", comment, missing: false });

/** Agent de chaque étape (le contrôle des workflows par défaut est tenu par les relecteurs). */
const AGENT_OF: Record<string, string> = {
  review: "agent-rev",
  security: "agent-sec",
  qa: "agent-qa",
};
const withAgents = (workflow: Workflow): Workflow => ({
  ...workflow,
  origin: "custom",
  steps: workflow.steps.map((step) => ({ ...step, agentId: AGENT_OF[step.id] ?? "agent-dev" })),
});
/** Le workflow d'exemple de #16, recopié en workflow de l'entreprise avec un agent par étape. */
const EXAMPLE_ID = "wf-example";
const example = (): Workflow =>
  withAgents({ ...(findDefaultWorkflow("dev-reviewed-tested") as Workflow), id: EXAMPLE_ID });
/** Workflow à deux étapes de la fixture : le développeur écrit et corrige, le relecteur contrôle. */
const mine = (override: Partial<Workflow> = {}): Workflow =>
  override.steps ? workflowFixture(override) : withAgents(workflowFixture(override));

const setup = async (extraTasks = [] as ReturnType<typeof taskFixture>[]) => {
  const world = createOrganisationWorld();
  await world.put({
    offices: [
      officeFixture({ id: "office-1", workingDirectory: "dev-dir" }),
      officeFixture({ id: "office-2", workingDirectory: "rev-dir", slot: { x: 1, y: 0 } }),
    ],
    agents: [
      agentFixture({ id: "agent-dev", name: "Dev", officeId: "office-1" }),
      agentFixture({ id: "agent-rev", name: "Rev", officeId: "office-2" }),
      agentFixture({ id: "agent-sec", name: "Sec", officeId: "office-2" }),
      agentFixture({ id: "agent-qa", name: "Qa", officeId: "office-1" }),
    ],
    tasks: [
      taskFixture({
        id: "task-1",
        title: "Ajouter un bouton",
        description: "Détails",
        agentId: null,
        status: "backlog",
      }),
      ...extraTasks,
    ],
  });
  await world.uow.run((tx) => tx.workflows.save(example()));
  const start = (taskId = "task-1", workflowId = EXAMPLE_ID) =>
    new StartWorkflowRun(...world.deps).execute(taskId, { workflowId });
  const claim = async (capacity = 5): Promise<TaskAssignment[]> => {
    const claimed = await new ClaimTasksForDispatch(...world.deps).execute(capacity);
    if (!claimed.ok) throw new Error(claimed.error.message);
    return claimed.value;
  };
  const apply = (event: TaskLifecycleEvent) =>
    new ApplyTaskLifecycleEvent(...world.deps).execute(event);
  const completed = (
    assignment: TaskAssignment,
    verdict?: StepVerdict,
    result = "Résultat",
  ): TaskLifecycleEvent => ({
    type: "completed",
    taskId: assignment.taskId,
    agentId: assignment.agent.id,
    attemptId: assignment.attemptId,
    result,
    resultTruncated: false,
    usage: USAGE,
    ...(verdict && { verdict }),
  });
  const started = (assignment: TaskAssignment) =>
    apply({
      type: "started",
      taskId: assignment.taskId,
      agentId: assignment.agent.id,
      attemptId: assignment.attemptId,
    });
  const task = (id = "task-1") => world.uow.snapshot().tasks.find((t) => t.id === id)!;
  const run = () => world.uow.snapshot().workflowRuns.at(-1)!;
  /** Une étape complète : la répartition réserve, l'agent termine. */
  const step = async (verdict?: StepVerdict, result?: string) => {
    const [assignment] = await claim();
    if (!assignment) throw new Error("Aucune étape à lancer.");
    const outcome = await apply(completed(assignment, verdict, result));
    return { assignment, outcome };
  };
  return { world, start, claim, apply, started, completed, task, run, step };
};

type CompletedEvent = Extract<TaskLifecycleEvent, { type: "completed" }>;
type Setup = Awaited<ReturnType<typeof setup>>;

describe("StartWorkflowRun", () => {
  it("lance le workflow : tâche « En cours » chez l'agent de la première étape, exécution en attente", async () => {
    const s = await setup();
    const started = await s.start();
    expect(started).toMatchObject({
      ok: true,
      value: {
        taskId: "task-1",
        workflowId: EXAMPLE_ID,
        status: "running",
        currentStepId: "develop",
        currentAttemptId: null,
        loops: 0,
      },
    });
    expect(s.task()).toMatchObject({
      status: "in_progress",
      agentId: "agent-dev",
      officeId: "office-1",
    });
    expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toContain("workflow.started");
  });

  it("accepte un workflow personnel de l'entreprise", async () => {
    const s = await setup();
    await s.world.uow.run((tx) => tx.workflows.save(mine({ id: "wf-mine" })));
    const started = await s.start("task-1", "wf-mine");
    expect(started).toMatchObject({ ok: true, value: { workflowId: "wf-mine" } });
  });

  it("refuse une tâche ou un workflow inconnu", async () => {
    const s = await setup();
    expect(await s.start("task-x")).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await s.start("task-1", "inconnu")).toMatchObject({
      ok: false,
      error: { code: "unknown_reference", field: "workflowId" },
    });
  });

  it("refuse un workflow par défaut (non lançable tel quel) sans rien écrire", async () => {
    const s = await setup();
    const before = s.world.uow.snapshot();
    const result = await s.start("task-1", "dev-reviewed-tested");
    expect(result).toMatchObject({ ok: false, error: { code: "workflow_not_launchable" } });
    expect(s.world.uow.snapshot()).toEqual(before);
  });

  it("refuse une étape dont l'agent a été renvoyé, sans bureau ou absente, sans rien écrire", async () => {
    const s = await setup();
    const broken = (agentId: string | null) =>
      mine({ id: "wf-broken" }).steps.map((step) =>
        step.id === "review" ? { ...step, agentId } : step,
      );
    const reviewIndex = 1;
    for (const [agentId, pattern] of [
      ["agent-renvoye", /Agent renvoyé/],
      [null, /choisissez un agent/i],
    ] as const) {
      await s.world.uow.run((tx) =>
        tx.workflows.save(mine({ id: "wf-broken", steps: broken(agentId) })),
      );
      const before = s.world.uow.snapshot();
      const result = await s.start("task-1", "wf-broken");
      expect(result).toMatchObject({
        ok: false,
        error: { field: `steps.${reviewIndex}.agentId` },
      });
      if (!result.ok) expect(result.error.message).toMatch(pattern);
      expect(s.world.uow.snapshot()).toEqual(before);
    }
  });

  it("un seul workflow actif par tâche", async () => {
    const s = await setup();
    await s.start();
    expect(await s.start()).toMatchObject({
      ok: false,
      error: { code: "workflow_run_active" },
    });
    expect(s.world.uow.snapshot().workflowRuns).toHaveLength(1);
  });

  it("refuse une tâche déjà en cours (hors workflow)", async () => {
    const s = await setup([
      taskFixture({ id: "task-2", agentId: "agent-dev", status: "in_progress" }),
    ]);
    expect(await s.start("task-2")).toMatchObject({
      ok: false,
      error: { code: "invalid_transition" },
    });
  });

  it("verrouille la tâche avant de la modifier", async () => {
    const s = await setup();
    const locks: string[] = [];
    await new StartWorkflowRun(recordLocks(s.world.uow, locks), s.world.ids, s.world.clock).execute(
      "task-1",
      { workflowId: EXAMPLE_ID },
    );
    expect(locks).toEqual(["task:task-1"]);
  });
});

describe("répartition d'une étape (ClaimTasksForDispatch)", () => {
  it("réserve l'étape en attente : nouvelle tentative, prompt d'étape et sorte envoyés au bridge", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    expect(assignment).toMatchObject({
      taskId: "task-1",
      agent: { id: "agent-dev", name: "Dev" },
      workingDirectory: "dev-dir",
      stepKind: "work",
    });
    expect(assignment?.prompt).toContain("Ajouter un bouton");
    expect(assignment?.prompt).toContain("--- Consignes de l'étape ---");
    expect(assignment?.prompt).toContain("Écris le code de la fonctionnalité");
    expect(s.task().attempt).toEqual({ id: assignment?.attemptId, claimedAt: 1_000 });
    expect(s.task().status).toBe("in_progress");
    expect(s.run().currentAttemptId).toBe(assignment?.attemptId);
    expect(s.run().history).toHaveLength(1);
  });

  it("l'affectation d'une étape porte les outils effectifs de l'agent de l'étape (#116)", async () => {
    const s = await setup();
    const docs = toolFixture({ id: "docs" });
    const browser = toolFixture({ id: "browser", kind: "browser", name: "Navigateur" });
    await s.world.uow.run(async (tx) => {
      await tx.tools.save(docs);
      await tx.tools.save(browser);
      const dev = await tx.agents.get("agent-dev");
      await tx.agents.save({ ...dev!, toolAccess: { mode: "explicit", toolIds: ["docs"] } });
    });
    await s.start();
    const [assignment] = await s.claim();
    expect(assignment?.agent.id).toBe("agent-dev");
    expect(assignment?.tools).toEqual([docs]);
  });

  it("ne renvoie rien tant que la session de l'étape tourne (pas de double envoi)", async () => {
    const s = await setup();
    await s.start();
    expect(await s.claim()).toHaveLength(1);
    expect(await s.claim()).toEqual([]);
  });

  it("l'étape attend un agent libre : occupé par une autre tâche, elle n'est pas lancée", async () => {
    const s = await setup([
      taskFixture({
        id: "task-2",
        agentId: "agent-dev",
        status: "in_progress",
        attempt: { id: "a", claimedAt: 1_000 },
      }),
    ]);
    await s.start();
    expect(await s.claim()).toEqual([]);
    expect(s.run().currentAttemptId).toBeNull();
  });

  it("une exécution en pause n'occupe ni l'agent ni la capacité", async () => {
    const s = await setup([taskFixture({ id: "task-2", agentId: "agent-dev", createdAt: 5 })]);
    await s.start();
    const [first] = await s.claim(1);
    expect(first?.taskId).toBe("task-1");
    await s.apply({
      type: "failed",
      taskId: "task-1",
      agentId: "agent-dev",
      attemptId: first?.attemptId as string,
      reason: "interrupted",
      message: "Interrompue.",
      usage: null,
    });
    expect(s.run().status).toBe("paused");
    const [other] = await s.claim(1);
    expect(other?.taskId).toBe("task-2");
  });
});

describe("enchaînement bout en bout (workflow d'exemple)", () => {
  const goThrough = async (s: Setup) => {
    const seen: { step: string; agent: string; kind: string | undefined; prompt: string }[] = [];
    const run = async (verdict?: StepVerdict, result?: string) => {
      const stepId = s.run().currentStepId;
      const { assignment } = await s.step(verdict, result);
      seen.push({
        step: stepId,
        agent: assignment.agent.id,
        kind: assignment.stepKind,
        prompt: assignment.prompt,
      });
    };
    return { seen, run };
  };

  it("revient au Développeur sur un KO, s'arrête après les tests QA, tâche « À valider »", async () => {
    const s = await setup();
    await s.start();
    const { seen, run } = await goThrough(s);

    await run(undefined, "Code v1");
    expect(s.task()).toMatchObject({
      status: "in_progress",
      agentId: "agent-rev",
      officeId: "office-2",
    });
    await run(KO("Renommer la variable."), "Compte rendu de relecture");
    expect(s.task()).toMatchObject({ status: "in_progress", agentId: "agent-dev" });
    await run(undefined, "Code v2");
    await run(OK);
    await run(OK);
    expect(s.task().status).toBe("in_progress");
    await run(OK, "Rapport QA");

    expect(seen.map((entry) => entry.step)).toEqual([
      "develop",
      "review",
      "fix-review",
      "review",
      "security",
      "qa",
    ]);
    expect(seen.map((entry) => entry.agent)).toEqual([
      "agent-dev",
      "agent-rev",
      "agent-dev",
      "agent-rev",
      "agent-sec",
      "agent-qa",
    ]);
    expect(seen.map((entry) => entry.kind)).toEqual([
      "work",
      "check",
      "work",
      "check",
      "check",
      "check",
    ]);
    // La relecture voit le travail ; la correction voit le travail et les remarques du KO.
    expect(seen[1]?.prompt).toContain("Code v1");
    expect(seen[2]?.prompt).toContain("Code v1");
    expect(seen[2]?.prompt).toContain("Renommer la variable.");
    expect(seen[3]?.prompt).toContain("Code v2");
    expect(seen[3]?.prompt).not.toContain("Renommer la variable.");

    expect(s.run()).toMatchObject({ status: "completed", loops: 1 });
    expect(s.task()).toMatchObject({ status: "review", result: "Code v2", attempt: null });
    expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toEqual(
      expect.arrayContaining(["workflow.started", "workflow.completed"]),
    );
    // Plus rien à répartir.
    expect(await s.claim()).toEqual([]);
  });

  it("la limite de tours de correction est respectée : arrêt, « À valider », motif", async () => {
    const s = await setup();
    await s.world.uow.run((tx) => tx.workflows.save(mine({ id: "wf-1", maxLoops: 1 })));
    await s.start("task-1", "wf-1");
    const { run } = await goThrough(s);
    await run(undefined, "Code v1");
    await run(KO("Premier défaut."));
    await run(undefined, "Code v2");
    await run(KO("Encore faux."));
    expect(s.run()).toMatchObject({ status: "stopped", stopReason: "too_many_loops" });
    expect(s.task()).toMatchObject({ status: "review", result: "Code v2" });
    expect(s.task().feedback).toBe(`${TOO_MANY_LOOPS_MESSAGE}\n\nEncore faux.`);
    expect(await s.claim()).toEqual([]);
    expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toContain("workflow.stopped");
  });

  it("« Valider quand même » et « Redemander » (#75) fonctionnent sur une tâche sortie d'un workflow arrêté pour trop de corrections", async () => {
    const stopOnLoops = async () => {
      const s = await setup();
      await s.world.uow.run((tx) => tx.workflows.save(mine({ id: "wf-1", maxLoops: 1 })));
      await s.start("task-1", "wf-1");
      const { run } = await goThrough(s);
      await run(undefined, "Code v1");
      await run(KO("Premier défaut."));
      await run(undefined, "Code v2");
      await run(KO("Encore faux."));
      expect(s.run().stopReason).toBe("too_many_loops");
      return s;
    };
    const approved = await stopOnLoops();
    expect(
      await new ChangeTaskStatus(...approved.world.deps).execute("task-1", "approve"),
    ).toMatchObject({
      ok: true,
      value: { status: "done" },
    });
    const reworked = await stopOnLoops();
    expect(
      await new ChangeTaskStatus(...reworked.world.deps).execute(
        "task-1",
        "rework",
        "Reprends le test.",
      ),
    ).toMatchObject({ ok: true, value: { status: "todo", feedback: "Reprends le test." } });
  });

  it("un contrôle terminé sans verdict est traité comme un KO", async () => {
    const s = await setup();
    await s.start();
    const { run } = await goThrough(s);
    await run(undefined, "Code");
    await run(undefined, "Sans verdict");
    expect(s.run().currentStepId).toBe("fix-review");
    expect(s.run().loops).toBe(1);
  });
});

describe("idempotence et robustesse", () => {
  it("une fin rejouée (snapshot à la reconnexion) ne fait pas avancer deux fois", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    const event = s.completed(assignment as TaskAssignment, undefined, "Code");
    expect(await s.apply(event)).toMatchObject({ ok: true, value: { outcome: "applied" } });
    const afterFirst = s.world.uow.snapshot();
    expect(await s.apply(event)).toMatchObject({ ok: true, value: { outcome: "ignored" } });
    expect(await s.apply(event)).toMatchObject({ ok: true, value: { outcome: "ignored" } });
    expect(s.world.uow.snapshot()).toEqual(afterFirst);
    expect(s.run().history).toHaveLength(1);
    // La répartition ne lance l'étape suivante qu'une fois.
    expect(await s.claim()).toHaveLength(1);
    expect(await s.claim()).toEqual([]);
  });

  it("deux relais simultanés de la même fin : un seul avance", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    const event = s.completed(assignment as TaskAssignment);
    const results = await Promise.all([s.apply(event), s.apply(event)]);
    const outcomes = results.map((r) => (r.ok ? r.value.outcome : "erreur")).sort();
    expect(outcomes).toEqual(["applied", "ignored"]);
    expect(s.run().history).toHaveLength(1);
  });

  it("started d'une autre tentative est ignoré : la tâche et l'exécution ne changent pas", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    const before = s.world.uow.snapshot();
    const result = await s.apply({
      type: "started",
      taskId: "task-1",
      agentId: "agent-dev",
      attemptId: `${assignment?.attemptId}-ancienne`,
    });
    expect(result).toMatchObject({ ok: true, value: { outcome: "ignored" } });
    expect(s.world.uow.snapshot()).toEqual(before);
  });

  it("une fin d'une autre tentative (ancienne exécution) est ignorée", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    const stale = { ...s.completed(assignment as TaskAssignment), attemptId: "ancienne" };
    expect(await s.apply(stale)).toMatchObject({ ok: true, value: { outcome: "ignored" } });
    expect(s.run().history[0]?.issue).toBe("running");
  });

  it("coupure pendant une étape : la réconciliation met en pause, sans sauter ni rejouer l'étape", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    await s.started(assignment as TaskAssignment);
    s.world.clock.advance(RECONCILE_GRACE_MS + 1);
    const reconciled = await new ReconcileRunningTasks(...s.world.deps).execute({ alive: [] });
    expect(reconciled).toMatchObject({ ok: true, value: { lost: ["task-1"] } });
    expect(s.run()).toMatchObject({
      status: "paused",
      currentStepId: "develop",
      pauseMessage: LOST_SESSION_MESSAGE,
    });
    expect(s.task()).toMatchObject({ status: "in_progress", attempt: null, failure: null });
    // Ni relancée toute seule…
    expect(await s.claim()).toEqual([]);
    // …ni avancée par une fin tardive de l'ancienne session.
    const late = await s.apply(s.completed(assignment as TaskAssignment));
    expect(late).toMatchObject({ ok: true, value: { outcome: "ignored" } });
    expect(s.run().currentStepId).toBe("develop");
  });

  it("la session est vivante au snapshot : elle n'est pas perdue, la fin rejouée avance une fois", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    s.world.clock.advance(RECONCILE_GRACE_MS + 1);
    const reconciled = await new ReconcileRunningTasks(...s.world.deps).execute({
      alive: [{ taskId: "task-1", attemptId: assignment?.attemptId as string }],
    });
    expect(reconciled).toMatchObject({ ok: true, value: { lost: [] } });
    expect(s.run().status).toBe("running");
  });

  it("une étape en attente de répartition n'est jamais déclarée perdue", async () => {
    const s = await setup();
    await s.start();
    await s.step();
    s.world.clock.advance(RECONCILE_GRACE_MS * 10);
    const reconciled = await new ReconcileRunningTasks(...s.world.deps).execute({ alive: [] });
    expect(reconciled).toMatchObject({ ok: true, value: { lost: [] } });
    expect(s.run()).toMatchObject({ status: "running", currentStepId: "review" });
    expect(await s.claim()).toHaveLength(1);
  });

  it("une exécution en pause n'est pas redéclarée perdue à chaque réconciliation", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    await s.started(assignment as TaskAssignment);
    s.world.clock.advance(RECONCILE_GRACE_MS + 1);
    await new ReconcileRunningTasks(...s.world.deps).execute({ alive: [] });
    const entries = s.world.uow.snapshot().activity.length;
    const again = await new ReconcileRunningTasks(...s.world.deps).execute({ alive: [] });
    expect(again).toMatchObject({ ok: true, value: { lost: [] } });
    expect(s.world.uow.snapshot().activity).toHaveLength(entries);
  });

  it("« remettre à faire » est refusé sur la tâche d'un workflow actif", async () => {
    const s = await setup();
    await s.start();
    await s.claim();
    const reset = await new ChangeTaskStatus(...s.world.deps).execute("task-1", "reset");
    expect(reset).toMatchObject({ ok: false, error: { code: "workflow_run_active" } });
    expect(s.task().status).toBe("in_progress");
  });
});

describe("échec d'une étape, relance et arrêt", () => {
  const failEvent = (
    assignment: TaskAssignment,
    type: "failed" | "rejected" = "failed",
  ): TaskLifecycleEvent =>
    type === "failed"
      ? {
          type,
          taskId: assignment.taskId,
          agentId: assignment.agent.id,
          attemptId: assignment.attemptId,
          reason: "interrupted",
          message: "Interrompue.",
          usage: null,
        }
      : {
          type,
          taskId: assignment.taskId,
          agentId: assignment.agent.id,
          attemptId: assignment.attemptId,
          reason: "agent_busy",
          message: "Agent occupé.",
        };

  it.each(["failed", "rejected"] as const)(
    "%s : le workflow est en pause, la tâche reste en cours",
    async (type) => {
      const s = await setup();
      await s.start();
      const [assignment] = await s.claim();
      await s.apply(failEvent(assignment as TaskAssignment, type));
      expect(s.run()).toMatchObject({ status: "paused", currentStepId: "develop" });
      expect(s.task()).toMatchObject({ status: "in_progress", attempt: null });
      expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toContain("workflow.paused");
    },
  );

  it("« Relancer l'étape » : nouvelle tentative de la même étape, puis le workflow continue", async () => {
    const s = await setup();
    await s.start();
    const [first] = await s.claim();
    await s.apply(failEvent(first as TaskAssignment));
    const retried = await new RetryWorkflowRun(...s.world.deps).execute("task-1");
    expect(retried).toMatchObject({
      ok: true,
      value: { status: "running", currentStepId: "develop", currentAttemptId: null },
    });
    const [second] = await s.claim();
    expect(second?.attemptId).not.toBe(first?.attemptId);
    expect(second?.stepKind).toBe("work");
    await s.apply(s.completed(second as TaskAssignment, undefined, "Code"));
    expect(s.run().currentStepId).toBe("review");
    expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toContain("workflow.resumed");
  });

  it("ne relance que depuis la pause, et une exécution inconnue est introuvable", async () => {
    const s = await setup();
    expect(await new RetryWorkflowRun(...s.world.deps).execute("task-1")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    await s.start();
    expect(await new RetryWorkflowRun(...s.world.deps).execute("task-1")).toMatchObject({
      ok: false,
      error: { code: "invalid_transition" },
    });
  });

  it("relancer échoue si l'agent du rôle n'existe plus, et l'exécution reste en pause", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    await s.apply(failEvent(assignment as TaskAssignment));
    await s.world.uow.run(async (tx) => {
      await tx.tasks.save({ ...s.task(), agentId: null });
      await tx.agents.delete("agent-dev");
    });
    const retried = await new RetryWorkflowRun(...s.world.deps).execute("task-1");
    expect(retried).toMatchObject({ ok: false, error: { code: "unknown_reference" } });
    expect(s.run().status).toBe("paused");
  });

  it("« Arrêter le workflow » : tâche « À valider » avec le travail déjà fait, exécution arrêtée", async () => {
    const s = await setup();
    await s.start();
    await s.step(undefined, "Code v1");
    const [review] = await s.claim();
    await s.apply(failEvent(review as TaskAssignment));
    const stopped = await new StopWorkflowRun(...s.world.deps).execute("task-1");
    expect(stopped).toMatchObject({ ok: true, value: { status: "stopped", stopReason: "user" } });
    expect(s.task()).toMatchObject({ status: "review", result: "Code v1", attempt: null });
    expect(s.task().feedback).toContain("arrêté");
    expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toContain("workflow.stopped");
    // Le workflow est terminé : plus rien à lancer, une nouvelle exécution est possible.
    expect(await s.claim()).toEqual([]);
  });

  it("refuse d'arrêter pendant qu'une session tourne, et d'arrêter ce qui n'existe pas", async () => {
    const s = await setup();
    expect(await new StopWorkflowRun(...s.world.deps).execute("task-1")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    await s.start();
    await s.claim();
    expect(await new StopWorkflowRun(...s.world.deps).execute("task-1")).toMatchObject({
      ok: false,
      error: { code: "invalid_transition" },
    });
    expect(s.run().status).toBe("running");
  });

  it("après un arrêt, on peut confier la tâche à un nouveau workflow (après « reprendre »)", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    await s.apply(failEvent(assignment as TaskAssignment));
    await new StopWorkflowRun(...s.world.deps).execute("task-1");
    await new ChangeTaskStatus(...s.world.deps).execute("task-1", "rework");
    expect(await s.start()).toMatchObject({ ok: true });
    expect(s.world.uow.snapshot().workflowRuns).toHaveLength(2);
  });
});

describe("réservation d'une étape et réconciliation (#56)", () => {
  const reconcile = (s: Setup, alive: { taskId: string; attemptId: string }[] = []) =>
    new ReconcileRunningTasks(...s.world.deps).execute({ alive });

  it("étape réservée mais pas démarrée : pas perdue tant que la réservation est vivante", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    // Le bridge se reconnecte 15 s plus tard sans avoir reçu l'affectation.
    s.world.clock.advance(15_000);
    expect(await reconcile(s)).toMatchObject({ ok: true, value: { lost: [] } });
    expect(s.run()).toMatchObject({
      status: "running",
      currentAttemptId: assignment?.attemptId,
    });
    expect(s.task().attempt?.id).toBe(assignment?.attemptId);
  });

  it("réservation expirée sans démarrage : l'étape retourne en attente de répartition (pas en pause)", async () => {
    const s = await setup();
    await s.start();
    const [first] = await s.claim();
    s.world.clock.advance(DISPATCH_LEASE_MS);
    expect(await reconcile(s)).toMatchObject({ ok: true, value: { lost: [] } });
    expect(s.run()).toMatchObject({
      status: "running",
      currentStepId: "develop",
      currentAttemptId: null,
      pauseMessage: null,
      history: [],
    });
    expect(s.task()).toMatchObject({ status: "in_progress", attempt: null });
    const [second] = await s.claim();
    expect(second?.attemptId).not.toBe(first?.attemptId);
    expect(second?.stepKind).toBe("work");
    // La fin tardive de l'ancienne tentative est ignorée.
    expect(await s.apply(s.completed(first as TaskAssignment))).toMatchObject({
      ok: true,
      value: { outcome: "ignored" },
    });
  });

  it("le démarrage relayé repousse la grâce : la session est jugée depuis son début", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    s.world.clock.advance(20_000);
    await s.started(assignment as TaskAssignment);
    expect(s.task().attempt?.claimedAt).toBe(21_000);
    s.world.clock.advance(RECONCILE_GRACE_MS - 1_000);
    expect(await reconcile(s)).toMatchObject({ ok: true, value: { lost: [] } });
    s.world.clock.advance(2_000);
    expect(await reconcile(s)).toMatchObject({ ok: true, value: { lost: ["task-1"] } });
    expect(s.run()).toMatchObject({ status: "paused", pauseMessage: LOST_SESSION_MESSAGE });
  });
});

describe("agent de l'étape devenu indisponible", () => {
  it("agent changé de bureau : pause avec un motif clair, relancer le suit dans son bureau", async () => {
    const s = await setup();
    await s.start();
    await s.step(undefined, "Code");
    expect(s.task().agentId).toBe("agent-rev");
    await s.world.uow.run((tx) =>
      tx.agents.save(agentFixture({ id: "agent-rev", name: "Rev", officeId: "office-1" })),
    );
    expect(await s.claim()).toEqual([]);
    expect(s.run().status).toBe("paused");
    expect(s.run().pauseMessage).toContain("bureau");
    expect(s.world.uow.snapshot().activity.map((e) => e.kind)).toContain("workflow.paused");
    expect(await new RetryWorkflowRun(...s.world.deps).execute("task-1")).toMatchObject({
      ok: true,
    });
    expect(s.task().officeId).toBe("office-1");
    const [assignment] = await s.claim();
    expect(assignment).toMatchObject({ agent: { id: "agent-rev" }, workingDirectory: "dev-dir" });
  });

  it("agent supprimé : pause avec un motif, jamais une attente silencieuse", async () => {
    const s = await setup();
    await s.start();
    await s.step(undefined, "Code");
    await s.world.uow.run(async (tx) => {
      await tx.agents.delete("agent-rev");
    });
    expect(await s.claim()).toEqual([]);
    expect(s.run()).toMatchObject({ status: "paused" });
    expect(s.run().pauseMessage).toContain("n'existe pas");
    // Un second passage ne réécrit rien.
    const before = s.world.uow.snapshot().activity.length;
    expect(await s.claim()).toEqual([]);
    expect(s.world.uow.snapshot().activity).toHaveLength(before);
  });
});

describe("consommation cumulée", () => {
  it("la tâche « À valider » porte la somme des étapes", async () => {
    const s = await setup();
    await s.start();
    await s.step(undefined, "Code");
    await s.step(OK);
    await s.step(OK);
    await s.step(OK);
    expect(s.task().status).toBe("review");
    expect(s.task().usage).toMatchObject({ numTurns: 4, durationMs: 40 });
  });
});

describe("GetWorkflowRun", () => {
  it("renvoie l'exécution active, sinon la dernière, sinon introuvable", async () => {
    const s = await setup();
    const get = () => new GetWorkflowRun(s.world.uow).execute("task-1");
    expect(await get()).toMatchObject({ ok: false, error: { code: "not_found" } });
    await s.start();
    expect(await get()).toMatchObject({
      ok: true,
      value: { current: true, run: { status: "running" } },
    });
    const [assignment] = await s.claim();
    await s.apply({
      type: "failed",
      taskId: "task-1",
      agentId: "agent-dev",
      attemptId: assignment?.attemptId as string,
      reason: "interrupted",
      message: "x",
      usage: null,
    });
    await new StopWorkflowRun(...s.world.deps).execute("task-1");
    expect(await get()).toMatchObject({
      ok: true,
      value: { current: true, run: { status: "stopped" } },
    });
    expect(await new GetWorkflowRun(s.world.uow).execute("task-x")).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("après « Redemander » puis un travail sans workflow, l'ancienne exécution n'est plus la courante", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    await s.apply({
      type: "failed",
      taskId: "task-1",
      agentId: "agent-dev",
      attemptId: assignment?.attemptId as string,
      reason: "interrupted",
      message: "x",
      usage: null,
    });
    await new StopWorkflowRun(...s.world.deps).execute("task-1");
    const get = () => new GetWorkflowRun(s.world.uow).execute("task-1");
    expect(await get()).toMatchObject({ ok: true, value: { current: true } });
    s.world.clock.advance(1_000);
    await new ChangeTaskStatus(...s.world.deps).execute("task-1", "rework", "Reprends.");
    expect(await get()).toMatchObject({ ok: true, value: { current: false } });
    // Un agent la refait hors workflow : la tâche est de nouveau « À valider », écrite après la fin du workflow.
    s.world.clock.advance(1_000);
    await s.world.uow.run((tx) =>
      tx.tasks.save({ ...s.task(), status: "review", updatedAt: s.world.clock.now() }),
    );
    expect(await get()).toMatchObject({ ok: true, value: { current: false } });
  });
});

describe("livrables d'une étape de workflow (#124)", () => {
  it("sont rattachés à l'agent et au bureau de l'étape qui les a produits, pas à ceux de l'étape suivante", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    const outcome = await s.apply({
      ...(s.completed(assignment!) as CompletedEvent),
      deliverables: [{ path: "src/bouton.ts", title: "Bouton", bytes: 42, origin: "created" }],
    });
    expect(outcome).toMatchObject({ ok: true, value: { outcome: "applied" } });
    // La suite du workflow est confiée à l'agent d'un autre bureau.
    expect(s.task()).toMatchObject({ agentId: "agent-rev", officeId: "office-2" });
    expect(s.world.uow.snapshot().deliverables).toEqual([
      expect.objectContaining({
        taskId: "task-1",
        agentId: "agent-dev",
        officeId: "office-1",
        workingDirectory: "dev-dir",
        path: "src/bouton.ts",
        kind: "code",
      }),
    ]);
  });

  it("une fin ignorée par le moteur n'enregistre rien", async () => {
    const s = await setup();
    await s.start();
    const [assignment] = await s.claim();
    await s.apply({
      ...(s.completed(assignment!) as CompletedEvent),
      attemptId: "ancienne",
      deliverables: [{ path: "a.md", title: "A", bytes: 1, origin: "created" }],
    });
    expect(s.world.uow.snapshot().deliverables).toEqual([]);
  });
});
