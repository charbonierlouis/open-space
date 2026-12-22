import { MISSING_VERDICT_COMMENT, type StepVerdict } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  agentFixture,
  workflowFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { DEFAULT_WORKFLOWS, findDefaultWorkflow } from "./default-workflows";
import {
  MAX_HISTORY_RESULT_LENGTH,
  TOO_MANY_LOOPS_MESSAGE,
  agentOfStep,
  currentStep,
  isAwaitingDispatch,
  isCurrentRun,
  retryRun,
  startWorkflowRun,
  stepCompleted,
  stepAbandoned,
  stepFailed,
  stepLaunched,
  stepStarted,
  stepUnavailable,
  stopRun,
  workflowProgress,
  type WorkflowRun,
} from "./workflow-run";
import type { Workflow } from "./workflow";

const OK: StepVerdict = { outcome: "ok", comment: "Bon.", missing: false };
const KO = (comment = "À corriger."): StepVerdict => ({ outcome: "ko", comment, missing: false });

const dev = agentFixture({ id: "agent-dev" });
const reviewer = agentFixture({ id: "agent-rev" });
const security = agentFixture({ id: "agent-sec" });
const qa = agentFixture({ id: "agent-qa" });
const AGENTS = [dev, reviewer, security, qa];
/** Agent de chaque étape des workflows par défaut (les autres étapes sont tenues par le développeur). */
const AGENT_OF: Record<string, string> = {
  review: "agent-rev",
  security: "agent-sec",
  qa: "agent-qa",
};

/** Workflow de l'entreprise bâti sur un workflow par défaut : chaque étape désigne un agent. */
const assigned = (workflow: Workflow, over: Record<string, string | null> = {}): Workflow => ({
  ...workflow,
  origin: "custom",
  steps: workflow.steps.map((step) => ({
    ...step,
    agentId:
      step.id in over ? (over[step.id] as string | null) : (AGENT_OF[step.id] ?? "agent-dev"),
  })),
});

const example = findDefaultWorkflow("dev-reviewed-tested") as Workflow;

const start = (workflow: Workflow = assigned(example)) => {
  const started = startWorkflowRun(
    { id: "run-1", now: 10 },
    { taskId: "task-1", workflow, agents: AGENTS },
  );
  if (!started.ok) throw new Error(started.error.message);
  return started.value;
};

/** Compteur d'étapes : chaque étape lancée prend une tentative neuve. */
function driver(initial: WorkflowRun) {
  let run = initial;
  let counter = 0;
  let now = 100;
  return {
    get run() {
      return run;
    },
    /** Lance l'étape courante (réservation) et renvoie sa tentative. */
    launch(): { attemptId: string; agentId: string } {
      counter += 1;
      const attemptId = `attempt-${counter}`;
      const started = stepStarted(run, attemptId, (now += 1));
      if (!started.ok) throw new Error(started.error.message);
      run = started.value;
      const record = run.history.at(-1);
      return { attemptId, agentId: record?.agentId as string };
    },
    finish(verdict?: StepVerdict, result = "Résultat") {
      const { attemptId, agentId } = this.launch();
      return this.complete(attemptId, agentId, verdict, result);
    },
    complete(attemptId: string, agentId: string, verdict?: StepVerdict, result = "Résultat") {
      const applied = stepCompleted(
        run,
        { attemptId, agentId, result, resultTruncated: false, ...(verdict && { verdict }) },
        (now += 1),
      );
      if (applied.outcome === "applied") run = applied.run;
      return applied;
    },
  };
}

describe("startWorkflowRun", () => {
  it("démarre sur l'étape de départ, en attente de répartition, sans tour de correction", () => {
    const run = start();
    expect(run).toMatchObject({
      id: "run-1",
      taskId: "task-1",
      workflowId: "dev-reviewed-tested",
      currentStepId: "develop",
      currentAttemptId: null,
      status: "running",
      stopReason: null,
      loops: 0,
      maxLoops: 3,
      history: [],
      lastWork: null,
      createdAt: 10,
      updatedAt: 10,
    });
    expect(isAwaitingDispatch(run)).toBe(true);
    expect(currentStep(run).id).toBe("develop");
  });

  it("garde un instantané des étapes : modifier le workflow ensuite ne change pas l'exécution", () => {
    const workflow = assigned(
      workflowFixture({ id: "w", steps: structuredClone(workflowFixture().steps) }),
    );
    const run = start(workflow);
    const edited = { ...workflow, steps: [], startStepId: "x", maxLoops: 9 };
    expect(edited.steps).toHaveLength(0);
    expect(run.steps).toEqual(workflow.steps);
    expect(run.steps).not.toBe(workflow.steps);
    expect(run.maxLoops).toBe(workflow.maxLoops);
  });

  it("l'affectation se déduit des étapes : chaque étape de l'exécution garde son agent", () => {
    const run = start();
    expect(run.steps.map((step) => [step.id, step.agentId])).toEqual(
      assigned(example).steps.map((step) => [step.id, step.agentId]),
    );
    expect(agentOfStep(run, currentStep(run))).toBe("agent-dev");
    expect(agentOfStep(run, run.steps.find((step) => step.id === "qa") as never)).toBe("agent-qa");
  });

  it("refuse un workflow par défaut : il se duplique d'abord, avec un agent par étape", () => {
    const result = startWorkflowRun(
      { id: "r", now: 1 },
      { taskId: "t", workflow: example, agents: AGENTS },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "workflow_not_launchable" } });
    if (!result.ok) expect(result.error.message).toMatch(/dupliquez/i);
  });

  it("refuse une étape sans agent, en désignant l'étape", () => {
    const index = example.steps.findIndex((step) => step.id === "qa");
    const result = startWorkflowRun(
      { id: "r", now: 1 },
      { taskId: "t", workflow: assigned(example, { qa: null }), agents: AGENTS },
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid", field: `steps.${index}.agentId` },
    });
    if (!result.ok) expect(result.error.message).toMatch(/choisissez un agent/i);
  });

  it("refuse un agent renvoyé, le CEO et un agent sans bureau (étape désignée)", () => {
    const index = example.steps.findIndex((step) => step.id === "qa");
    const field = `steps.${index}.agentId`;
    const attempt = (agents: typeof AGENTS) =>
      startWorkflowRun({ id: "r", now: 1 }, { taskId: "t", workflow: assigned(example), agents });
    const gone = attempt([dev, reviewer, security]);
    expect(gone).toMatchObject({ ok: false, error: { code: "unknown_reference", field } });
    if (!gone.ok) expect(gone.error.message).toMatch(/Agent renvoyé/);
    expect(attempt([dev, reviewer, security, { ...qa, kind: "ceo" }])).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
    expect(attempt([dev, reviewer, security, { ...qa, officeId: null }])).toMatchObject({
      ok: false,
      error: { code: "invalid", field },
    });
  });
});

describe("stepStarted", () => {
  it("enregistre la tentative et l'agent du rôle dans l'historique", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    expect(agentId).toBe("agent-dev");
    expect(d.run.currentAttemptId).toBe(attemptId);
    expect(isAwaitingDispatch(d.run)).toBe(false);
    expect(d.run.history).toEqual([
      {
        stepId: "develop",
        agentId: "agent-dev",
        attemptId,
        startedAt: 101,
        finishedAt: null,
        issue: "running",
        result: null,
        resultTruncated: false,
        verdict: null,
        failure: null,
        launchedAt: null,
      },
    ]);
  });

  it("refuse de relancer une étape déjà lancée", () => {
    const d = driver(start());
    d.launch();
    expect(stepStarted(d.run, "autre", 200)).toMatchObject({
      ok: false,
      error: { code: "invalid_transition" },
    });
  });
});

describe("démarrage confirmé par le bridge", () => {
  it("stepLaunched note l'instant du démarrage de la tentative courante, une seule fois", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    const launched = stepLaunched(d.run, { attemptId, agentId }, 150);
    expect(launched?.history[0]?.launchedAt).toBe(150);
    expect(stepLaunched(launched as WorkflowRun, { attemptId, agentId }, 160)).toBeNull();
  });

  it("ignore une autre tentative, un autre agent ou une étape non lancée", () => {
    const d = driver(start());
    expect(stepLaunched(d.run, { attemptId: "x", agentId: "agent-dev" }, 1)).toBeNull();
    const { attemptId } = d.launch();
    expect(stepLaunched(d.run, { attemptId: "autre", agentId: "agent-dev" }, 1)).toBeNull();
    expect(stepLaunched(d.run, { attemptId, agentId: "agent-rev" }, 1)).toBeNull();
  });

  it("stepAbandoned : une réservation jamais démarrée retourne en attente, sans trace dans l'historique", () => {
    const d = driver(start());
    d.launch();
    const abandoned = stepAbandoned(d.run, 400);
    expect(abandoned).toMatchObject({
      status: "running",
      currentStepId: "develop",
      currentAttemptId: null,
      history: [],
      updatedAt: 400,
    });
    expect(isAwaitingDispatch(abandoned)).toBe(true);
  });
});

describe("enchaînement du workflow d'exemple (dev-reviewed-tested)", () => {
  it("KO à la relecture : retour au développeur, puis relecture, sécurité, QA, fin", () => {
    const d = driver(start());
    const visited: string[] = [];
    const step = (verdict?: StepVerdict, result?: string) => {
      visited.push(d.run.currentStepId as string);
      return d.finish(verdict, result);
    };

    expect(step(undefined, "Code v1")).toMatchObject({
      decision: { kind: "next", stepId: "review", viaKo: false },
    });
    expect(step(KO("Nommer mieux."), "Compte rendu 1")).toMatchObject({
      decision: { kind: "next", stepId: "fix-review", viaKo: true },
    });
    expect(d.run.loops).toBe(1);
    expect(step(undefined, "Code v2")).toMatchObject({
      decision: { kind: "next", stepId: "review", viaKo: false },
    });
    expect(step(OK)).toMatchObject({ decision: { kind: "next", stepId: "security" } });
    expect(step(OK)).toMatchObject({ decision: { kind: "next", stepId: "qa" } });
    expect(step(OK)).toMatchObject({ decision: { kind: "finished" } });

    expect(visited).toEqual(["develop", "review", "fix-review", "review", "security", "qa"]);
    expect(d.run).toMatchObject({ status: "completed", stopReason: null, loops: 1 });
    expect(d.run.history.map((record) => [record.stepId, record.issue])).toEqual([
      ["develop", "ok"],
      ["review", "ko"],
      ["fix-review", "ok"],
      ["review", "ok"],
      ["security", "ok"],
      ["qa", "ok"],
    ]);
    // Les agents suivent les rôles.
    expect(d.run.history.map((record) => record.agentId)).toEqual([
      "agent-dev",
      "agent-rev",
      "agent-dev",
      "agent-rev",
      "agent-sec",
      "agent-qa",
    ]);
  });

  it("KO à la QA : retour au développeur puis relecture complète", () => {
    const d = driver(start());
    d.finish();
    d.finish(OK);
    d.finish(OK);
    expect(d.finish(KO("Le bouton plante."))).toMatchObject({
      decision: { kind: "next", stepId: "fix-qa", viaKo: true },
    });
    expect(d.run.pendingKoComment).toBe("Le bouton plante.");
    expect(d.finish()).toMatchObject({ decision: { kind: "next", stepId: "review" } });
    expect(d.run.pendingKoComment).toBeNull();
  });

  it("transmet le dernier travail (pas les comptes rendus de contrôle) et les remarques du KO", () => {
    const d = driver(start());
    d.finish(undefined, "Code v1");
    expect(d.run.lastWork).toEqual({ result: "Code v1", truncated: false });
    d.finish(KO("Remarque"), "Compte rendu de relecture");
    expect(d.run.lastWork).toEqual({ result: "Code v1", truncated: false });
    expect(d.run.pendingKoComment).toBe("Remarque");
    expect(currentStep(d.run).id).toBe("fix-review");
  });

  it("un contrôle sans verdict est un KO manquant (jamais un OK)", () => {
    const d = driver(start());
    d.finish();
    expect(d.finish(undefined, "Rien")).toMatchObject({
      decision: { kind: "next", stepId: "fix-review", viaKo: true },
    });
    expect(d.run.pendingKoComment).toBe(MISSING_VERDICT_COMMENT);
    expect(d.run.history.at(-1)?.verdict).toEqual({
      outcome: "ko",
      comment: MISSING_VERDICT_COMMENT,
      missing: true,
    });
  });

  it("une étape de travail ignore un verdict reçu", () => {
    const d = driver(start());
    expect(d.finish(KO())).toMatchObject({ decision: { kind: "next", stepId: "review" } });
    expect(d.run.history[0]?.verdict).toBeNull();
    expect(d.run.loops).toBe(0);
  });

  it("un KO dont la suite est « Terminer » termine le workflow", () => {
    const workflow = DEFAULT_WORKFLOWS.find((w) => w.id === "dev-reviewed") as Workflow;
    const ending: Workflow = {
      ...workflow,
      steps: workflow.steps.map((step) =>
        step.type === "check" ? { ...step, onKo: { kind: "end" } } : step,
      ),
    };
    const d = driver(start(assigned(ending)));
    d.finish();
    expect(d.finish(KO())).toMatchObject({ decision: { kind: "finished" } });
    expect(d.run.status).toBe("completed");
    expect(d.run.history.at(-1)?.issue).toBe("ko");
  });
});

describe("boucles bornées", () => {
  const limited = (maxLoops: number) => {
    const workflow = DEFAULT_WORKFLOWS.find((w) => w.id === "dev-reviewed") as Workflow;
    return driver(start(assigned({ ...workflow, maxLoops })));
  };

  it("accepte autant de tours de correction que la limite, puis s'arrête au suivant", () => {
    const d = limited(2);
    d.finish();
    expect(d.finish(KO("un"))).toMatchObject({ decision: { kind: "next", stepId: "fix" } });
    d.finish();
    expect(d.finish(KO("deux"))).toMatchObject({ decision: { kind: "next", stepId: "fix" } });
    d.finish();
    const last = d.finish(KO("trois"));
    expect(last).toMatchObject({ outcome: "applied", decision: { kind: "too_many_loops" } });
    expect(d.run).toMatchObject({ status: "stopped", stopReason: "too_many_loops", loops: 3 });
    expect(TOO_MANY_LOOPS_MESSAGE).toBe("Trop de corrections : à vous de décider");
    expect(d.run.history.at(-1)).toMatchObject({ stepId: "review", issue: "ko" });
  });

  it("un workflow arrêté n'accepte plus de fin", () => {
    const d = limited(1);
    d.finish();
    d.finish(KO());
    d.finish();
    d.finish(KO());
    expect(d.run.status).toBe("stopped");
    expect(d.complete("attempt-x", "agent-rev", OK)).toEqual({ outcome: "ignored" });
  });
});

describe("idempotence", () => {
  it("une fin rejouée pour une tentative déjà traitée ne fait pas avancer deux fois", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    expect(d.complete(attemptId, agentId)).toMatchObject({ outcome: "applied" });
    const after = d.run;
    expect(d.complete(attemptId, agentId)).toEqual({ outcome: "ignored" });
    expect(d.run).toBe(after);
  });

  it("ignore la fin d'une autre tentative que l'étape en cours", () => {
    const d = driver(start());
    const { agentId } = d.launch();
    expect(d.complete("une-ancienne-tentative", agentId)).toEqual({ outcome: "ignored" });
  });

  it("ignore la fin envoyée par un autre agent que celui de l'étape", () => {
    const d = driver(start());
    const { attemptId } = d.launch();
    expect(d.complete(attemptId, "agent-rev")).toEqual({ outcome: "ignored" });
  });

  it("ignore une fin tant que l'étape n'a pas été lancée", () => {
    const d = driver(start());
    expect(d.complete("attempt-1", "agent-dev")).toEqual({ outcome: "ignored" });
  });
});

describe("échec d'une étape, reprise et arrêt", () => {
  const fail = (d: ReturnType<typeof driver>, attemptId: string, agentId: string) =>
    stepFailed(d.run, { attemptId, agentId, message: "Interrompue." }, 500);

  it("met le workflow en pause et note l'échec dans l'historique", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    const failed = fail(d, attemptId, agentId);
    expect(failed.outcome).toBe("applied");
    if (failed.outcome !== "applied") return;
    expect(failed.run).toMatchObject({
      status: "paused",
      currentStepId: "develop",
      currentAttemptId: null,
      pauseMessage: "Interrompue.",
    });
    expect(failed.run.history[0]).toMatchObject({
      issue: "failed",
      failure: "Interrompue.",
      finishedAt: 500,
    });
  });

  it("ignore l'échec d'une autre tentative ou déjà traité", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    expect(fail(d, "autre", agentId)).toEqual({ outcome: "ignored" });
    const failed = fail(d, attemptId, agentId);
    if (failed.outcome !== "applied") throw new Error("attendu");
    expect(stepFailed(failed.run, { attemptId, agentId, message: "x" }, 600)).toEqual({
      outcome: "ignored",
    });
  });

  it("une fin tardive d'une étape déjà en pause est ignorée (aucun saut d'étape)", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    const failed = fail(d, attemptId, agentId);
    if (failed.outcome !== "applied") throw new Error("attendu");
    const late = stepCompleted(
      failed.run,
      { attemptId, agentId, result: "tard", resultTruncated: false },
      700,
    );
    expect(late).toEqual({ outcome: "ignored" });
  });

  it("« Relancer l'étape » reprend la même étape sous une nouvelle tentative", () => {
    const d = driver(start());
    d.finish();
    d.finish(KO("Remarque"));
    const { attemptId, agentId } = d.launch();
    const failed = fail(d, attemptId, agentId);
    if (failed.outcome !== "applied") throw new Error("attendu");
    const retried = retryRun(failed.run, 800);
    expect(retried.ok).toBe(true);
    if (!retried.ok) return;
    expect(retried.value).toMatchObject({
      status: "running",
      currentStepId: "fix-review",
      currentAttemptId: null,
      pauseMessage: null,
      pendingKoComment: "Remarque",
      loops: 1,
    });
    expect(isAwaitingDispatch(retried.value)).toBe(true);
    // L'ancienne tentative ne peut plus rien terminer.
    expect(
      stepCompleted(
        retried.value,
        { attemptId, agentId, result: "x", resultTruncated: false },
        900,
      ),
    ).toEqual({ outcome: "ignored" });
  });

  it("ne relance que depuis la pause", () => {
    const run = start();
    expect(retryRun(run, 2)).toMatchObject({ ok: false, error: { code: "invalid_transition" } });
  });

  it("« Arrêter le workflow » : arrêté par l'utilisateur, plus rien ne s'applique", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    const failed = fail(d, attemptId, agentId);
    if (failed.outcome !== "applied") throw new Error("attendu");
    const stopped = stopRun(failed.run, 900);
    expect(stopped.ok).toBe(true);
    if (!stopped.ok) return;
    expect(stopped.value).toMatchObject({ status: "stopped", stopReason: "user", updatedAt: 900 });
    expect(retryRun(stopped.value, 901)).toMatchObject({ ok: false });
    expect(stopRun(stopped.value, 902)).toMatchObject({
      ok: false,
      error: { code: "invalid_transition" },
    });
  });

  it("refuse d'arrêter pendant qu'une session tourne (la fin serait perdue)", () => {
    const d = driver(start());
    d.launch();
    expect(stopRun(d.run, 5)).toMatchObject({ ok: false, error: { code: "invalid_transition" } });
  });

  it("autorise l'arrêt d'une étape en attente de répartition", () => {
    expect(stopRun(start(), 5)).toMatchObject({ ok: true, value: { status: "stopped" } });
  });

  it("agent indisponible au moment de lancer l'étape : pause avec le motif", () => {
    const paused = stepUnavailable(start(), "L'agent n'est plus disponible.", 50);
    expect(paused).toMatchObject({
      status: "paused",
      pauseMessage: "L'agent n'est plus disponible.",
      currentAttemptId: null,
    });
  });
});

describe("résultats bornés", () => {
  it("tronque le résultat gardé dans l'historique, pas le dernier travail", () => {
    const d = driver(start());
    const long = "x".repeat(MAX_HISTORY_RESULT_LENGTH + 50);
    d.finish(undefined, long);
    const record = d.run.history[0];
    expect(record?.result).toHaveLength(MAX_HISTORY_RESULT_LENGTH);
    expect(record?.resultTruncated).toBe(true);
    expect(d.run.lastWork).toEqual({ result: long, truncated: false });
  });

  it("garde l'indicateur de troncature reçu du bridge", () => {
    const d = driver(start());
    const { attemptId, agentId } = d.launch();
    const applied = stepCompleted(
      d.run,
      { attemptId, agentId, result: "court", resultTruncated: true },
      300,
    );
    if (applied.outcome !== "applied") throw new Error("attendu");
    expect(applied.run.lastWork).toEqual({ result: "court", truncated: true });
    expect(applied.run.history[0]?.resultTruncated).toBe(true);
  });
});

describe("isCurrentRun : l'exécution est-elle celle qui explique la tâche aujourd'hui ?", () => {
  const run = (override: Partial<WorkflowRun> = {}): WorkflowRun => ({
    ...(workflowRunFixture() as WorkflowRun),
    status: "stopped",
    stopReason: "too_many_loops",
    updatedAt: 50,
    ...override,
  });

  it("une exécution active l'est toujours", () => {
    expect(isCurrentRun(run({ status: "running" }), { status: "in_progress", updatedAt: 99 })).toBe(
      true,
    );
    expect(isCurrentRun(run({ status: "paused" }), { status: "in_progress", updatedAt: 99 })).toBe(
      true,
    );
  });

  it("terminée ou arrêtée : oui tant que la tâche « À valider » n'a pas été touchée depuis", () => {
    expect(isCurrentRun(run(), { status: "review", updatedAt: 50 })).toBe(true);
    expect(
      isCurrentRun(run({ status: "completed", stopReason: null }), {
        status: "review",
        updatedAt: 50,
      }),
    ).toBe(true);
  });

  it("la tâche a été redemandée puis refaite sans workflow (réécrite après la fin) : non", () => {
    expect(isCurrentRun(run(), { status: "review", updatedAt: 80 })).toBe(false);
  });

  it("la tâche n'est plus « À valider » (redemandée, validée, en cours) : non", () => {
    for (const status of ["backlog", "todo", "in_progress", "done"] as const) {
      expect(isCurrentRun(run(), { status, updatedAt: 50 })).toBe(false);
    }
  });
});

describe("exécution lancée par un agent (#213)", () => {
  it("sans trace d'agent par défaut", () => {
    expect(start().startedByAgent).toBeNull();
  });

  it("garde la trace de l'agent qui lance : agent, tâche source, demande", () => {
    const startedByAgent = { agentId: "agent-dev", sourceTaskId: "source", requestId: "req-1" };
    const started = startWorkflowRun(
      { id: "run-2", now: 10 },
      { taskId: "task-1", workflow: assigned(example), agents: AGENTS, startedByAgent },
    );
    expect(started).toMatchObject({ ok: true, value: { startedByAgent } });
  });
});

describe("workflowProgress : où en est une exécution (#312)", () => {
  const progress = (override: Partial<WorkflowRun>) =>
    workflowProgress(workflowRunFixture({ currentStepId: "review", ...override }));

  it("donne la place de l'étape courante, le total, son titre et l'état", () => {
    expect(progress({})).toEqual({
      stepIndex: 2,
      stepCount: 3,
      stepTitle: "Relire",
      status: "running",
    });
    expect(progress({ status: "paused" }).status).toBe("paused");
    expect(progress({ status: "completed" }).status).toBe("done");
    expect(progress({ status: "stopped" }).status).toBe("stopped");
  });
});
