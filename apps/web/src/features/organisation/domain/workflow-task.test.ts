import { describe, expect, it } from "vitest";
import { dispatchView } from "./dispatch";
import {
  agentFixture,
  taskFixture,
  workflowRunFixture,
} from "../../../testing/organisation-fixtures";
import { DISPATCH_LEASE_MS, MAX_TASK_RESULT_LENGTH } from "./task";
import {
  abandonStaleStep,
  addUsage,
  advanceWorkflowTask,
  beginWorkflowTask,
  claimWorkflowStep,
  finishWorkflowTask,
} from "./workflow-task";

const agent = agentFixture({ id: "agent-2", officeId: "office-2" });

describe("beginWorkflowTask", () => {
  it("passe la tâche à faire « En cours » chez l'agent de la première étape (et son bureau)", () => {
    const task = taskFixture({
      status: "todo",
      result: "ancien",
      feedback: "vieux retour",
      reviewedResult: "vieux",
      failure: { kind: "lost", message: "perdue" },
    });
    const result = beginWorkflowTask(task, agent, 50);
    expect(result).toMatchObject({
      ok: true,
      value: {
        status: "in_progress",
        agentId: "agent-2",
        officeId: "office-2",
        attempt: null,
        failure: null,
        result: null,
        feedback: null,
        reviewedResult: null,
        updatedAt: 50,
      },
    });
  });

  it("accepte une tâche du backlog", () => {
    const task = taskFixture({ status: "backlog", agentId: null });
    expect(beginWorkflowTask(task, agent, 1)).toMatchObject({
      ok: true,
      value: { status: "in_progress", agentId: "agent-2" },
    });
  });

  it("refuse une tâche en cours, à valider ou terminée", () => {
    for (const status of ["in_progress", "review", "done"] as const) {
      expect(beginWorkflowTask(taskFixture({ status }), agent, 1)).toMatchObject({
        ok: false,
        error: { code: "invalid_transition" },
      });
    }
  });

  it("refuse une tâche réservée (réservation active) ou qui tourne ailleurs", () => {
    const claimed = taskFixture({ attempt: { id: "a", claimedAt: 1_000 } });
    expect(beginWorkflowTask(claimed, agent, 1_000 + DISPATCH_LEASE_MS - 1)).toMatchObject({
      ok: false,
      error: { code: "task_claimed" },
    });
    const elsewhere = taskFixture({
      failure: { kind: "running_elsewhere", message: "m", since: 1 },
    });
    expect(beginWorkflowTask(elsewhere, agent, 5)).toMatchObject({
      ok: false,
      error: { code: "task_in_progress" },
    });
  });

  it("accepte une réservation expirée", () => {
    const expired = taskFixture({ attempt: { id: "a", claimedAt: 1_000 } });
    expect(beginWorkflowTask(expired, agent, 1_000 + DISPATCH_LEASE_MS)).toMatchObject({
      ok: true,
      value: { attempt: null },
    });
  });

  it("refuse un agent sans bureau", () => {
    expect(beginWorkflowTask(taskFixture(), { ...agent, officeId: null }, 1)).toMatchObject({
      ok: false,
      error: { code: "invalid" },
    });
  });
});

describe("avancer la tâche d'un workflow", () => {
  const running = taskFixture({ status: "in_progress", attempt: { id: "att-1", claimedAt: 5 } });

  it("la tâche reste « En cours » : nouvel agent, nouveau bureau, plus de tentative", () => {
    expect(advanceWorkflowTask(running, agent, 60)).toMatchObject({
      status: "in_progress",
      agentId: "agent-2",
      officeId: "office-2",
      attempt: null,
      failure: null,
      updatedAt: 60,
    });
  });

  it("la réservation de l'étape pose la tentative sans changer le statut", () => {
    const pending = advanceWorkflowTask(running, agent, 60);
    expect(claimWorkflowStep(pending, "att-2", 70)).toMatchObject({
      status: "in_progress",
      attempt: { id: "att-2", claimedAt: 70 },
    });
  });

  it("vue de répartition : une tâche en attente ressemble à une tâche à faire", () => {
    const pending = advanceWorkflowTask(running, agent, 60);
    expect(dispatchView(pending, "awaiting")[0]).toMatchObject({
      status: "todo",
      agentId: "agent-2",
    });
  });
});

describe("finishWorkflowTask", () => {
  const running = taskFixture({ status: "in_progress" });

  it("passe « À valider » avec le résultat, sans tentative", () => {
    const done = finishWorkflowTask(
      running,
      { result: "Code", resultTruncated: false, feedback: null, usage: null },
      90,
    );
    expect(done).toMatchObject({
      status: "review",
      result: "Code",
      resultTruncated: false,
      feedback: null,
      attempt: null,
      failure: null,
      updatedAt: 90,
    });
  });

  it("garde le motif en retour de relecture et borne le résultat", () => {
    const long = "y".repeat(MAX_TASK_RESULT_LENGTH + 10);
    const done = finishWorkflowTask(
      running,
      {
        result: long,
        resultTruncated: false,
        feedback: "Trop de corrections : à vous de décider",
        usage: null,
      },
      90,
    );
    expect(done.feedback).toBe("Trop de corrections : à vous de décider");
    expect(done.result).toHaveLength(MAX_TASK_RESULT_LENGTH);
    expect(done.resultTruncated).toBe(true);
  });

  it("sans résultat, la tâche n'en a pas", () => {
    const done = finishWorkflowTask(
      running,
      { result: null, resultTruncated: false, feedback: "Arrêté", usage: null },
      90,
    );
    expect(done).toMatchObject({ status: "review", result: null });
  });
});

describe("addUsage", () => {
  const usage = (n: number) => ({
    inputTokens: n,
    outputTokens: 2 * n,
    cacheReadInputTokens: 3 * n,
    cacheCreationInputTokens: 4 * n,
    costUsd: 0.5 * n,
    durationMs: 10 * n,
    numTurns: n,
  });

  it("additionne chaque compteur", () => {
    expect(addUsage(usage(1), usage(2))).toEqual(usage(3));
  });

  it("une consommation absente ne change rien", () => {
    expect(addUsage(null, usage(2))).toEqual(usage(2));
    expect(addUsage(usage(2), null)).toEqual(usage(2));
    expect(addUsage(null, null)).toBeNull();
  });
});

describe("abandonStaleStep : étape réservée jamais démarrée (#465)", () => {
  const record = {
    stepId: "write",
    agentId: "agent-1",
    attemptId: "att-1",
    startedAt: 0,
    finishedAt: null,
    issue: "running" as const,
    result: null,
    resultTruncated: false,
    verdict: null,
    failure: null,
    launchedAt: null,
  };
  const task = taskFixture({ status: "in_progress", attempt: { id: "att-1", claimedAt: 0 } });
  const run = workflowRunFixture({ currentAttemptId: "att-1", history: [record] });
  const expired = DISPATCH_LEASE_MS;

  it("libère la tentative à l'expiration de la réservation", () => {
    expect(abandonStaleStep(task, run, expired)).toMatchObject({
      task: { status: "in_progress", attempt: null, updatedAt: expired },
      run: { currentAttemptId: null, history: [], updatedAt: expired },
    });
  });

  it("lève la pause avec la tentative : l'une n'existe pas sans l'autre (#423)", () => {
    const released = abandonStaleStep({ ...task, pausedAt: 1 }, run, expired);
    expect(released?.task).toMatchObject({ attempt: null, pausedAt: null });
  });

  it("rend une étape de groupe à son groupe", () => {
    const held = { ...task, groupId: "devs" };
    expect(abandonStaleStep(held, run, expired)?.task).toMatchObject({
      agentId: null,
      groupId: "devs",
    });
  });

  it.each([
    ["réservation valide", task, run, expired - 1],
    ["étape démarrée", task, { ...run, history: [{ ...record, launchedAt: 1 }] }, expired],
    ["aucune tentative en cours", task, { ...run, currentAttemptId: null }, expired],
    ["workflow en pause", task, { ...run, status: "paused" as const }, expired],
    ["tâche sans réservation", { ...task, attempt: null }, run, expired],
  ])("%s : rien", (_case, t, r, now) => {
    expect(abandonStaleStep(t, r, now)).toBeNull();
  });
});
