import { describe, expect, it } from "vitest";
import type { TaskUsage } from "@open-space/shared/domain";
import type { Result } from "./result";
import { selectDispatchable } from "./dispatch";
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_RESULT_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  approveTask,
  assignTask,
  completeTask,
  createTask,
  ensureTaskDeletable,
  claimTask,
  DISPATCH_LEASE_MS,
  failTask,
  isBlockingFailure,
  isRunningElsewhere,
  isSessionLost,
  loseTask,
  RECONCILE_GRACE_MS,
  retryTask,
  isTransientRejection,
  isUsageLimitPause,
  LOST_SESSION_MESSAGE,
  rejectTask,
  reworkTask,
  resetTask,
  startTask,
  updateTask,
  validateTaskDraft,
  type Task,
} from "./task";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 100,
  numTurns: 1,
};
const ada = { id: "a1", officeId: "o1", kind: "hired" as const };

const base = (override: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: "o1",
  agentId: "a1",
  groupId: null,
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
  attempt: null,
  feedback: null,
  reviewedResult: null,
  reviewedResultTruncated: false,
  pausedAt: null,
  pendingQuestion: null,
  exchanges: [],
  ceoDecision: null,
  routine: null,
  createdByAgent: null,
  completedAt: null,
  createdAt: 1,
  updatedAt: 1,
  ...override,
});

const value = <T>(
  result: { ok: true; value: T } | { ok: false; error: { message: string } },
): T => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("createTask", () => {
  it("crée une tâche non affectée dans le backlog", () => {
    expect(
      value(
        createTask(
          { id: "t1", now: 7 },
          { officeId: "o1", title: " Écrire ", description: "d" },
          null,
        ),
      ),
    ).toEqual({
      id: "t1",
      title: "Écrire",
      description: "d",
      status: "backlog",
      officeId: "o1",
      agentId: null,
      groupId: null,
      result: null,
      resultTruncated: false,
      failure: null,
      usage: null,
      attempt: null,
      feedback: null,
      reviewedResult: null,
      reviewedResultTruncated: false,
      pausedAt: null,
      pendingQuestion: null,
      exchanges: [],
      ceoDecision: null,
      routine: null,
      createdByAgent: null,
      completedAt: null,
      createdAt: 7,
      updatedAt: 7,
    });
  });

  it("affecte un agent du même bureau : la tâche est à faire", () => {
    const task = value(
      createTask({ id: "t", now: 1 }, { officeId: "o1", title: "x", description: "" }, ada),
    );
    expect(task).toMatchObject({ agentId: "a1", status: "todo" });
  });

  it("refuse un agent d'un autre bureau ou sans bureau", () => {
    const input = { officeId: "o1", title: "x", description: "" };
    expect(createTask({ id: "t", now: 1 }, input, { id: "a", officeId: "o2" })).toMatchObject({
      ok: false,
      error: { code: "agent_not_in_office" },
    });
    expect(createTask({ id: "t", now: 1 }, input, { id: "a", officeId: null }).ok).toBe(false);
  });

  it.each([
    ["titre vide", { title: "  " }, "title"],
    ["titre de 201 caractères", { title: "x".repeat(201) }, "title"],
    ["description de 20 001 caractères", { description: "x".repeat(20_001) }, "description"],
  ])("refuse : %s", (_name, override, field) => {
    expect(
      createTask(
        { id: "t", now: 1 },
        { officeId: "o1", title: "x", description: "", ...override },
        null,
      ),
    ).toMatchObject({ ok: false, error: { code: "invalid", field } });
  });

  it("accepte 200 et 20 000 caractères", () => {
    expect(
      createTask(
        { id: "t", now: 1 },
        { officeId: "o1", title: "x".repeat(200), description: "x".repeat(20_000) },
        null,
      ).ok,
    ).toBe(true);
  });
});

describe("updateTask", () => {
  it("modifie titre et description d'une tâche du backlog", () => {
    expect(
      value(updateTask(base({ status: "backlog", agentId: null }), { title: "Neuf" }, 9)),
    ).toMatchObject({ title: "Neuf", status: "backlog", updatedAt: 9 });
  });

  it("modifie titre et description d'une tâche à faire", () => {
    expect(value(updateTask(base(), { title: " Neuf ", description: "d" }, 9))).toMatchObject({
      title: "Neuf",
      description: "d",
      updatedAt: 9,
    });
    expect(value(updateTask(base({ description: "z" }), { title: "t" }, 9)).description).toBe("z");
  });

  it("valide les champs", () => {
    expect(updateTask(base(), { title: "" }, 9)).toMatchObject({ error: { field: "title" } });
    expect(updateTask(base(), { description: "x".repeat(20_001) }, 9)).toMatchObject({
      error: { field: "description" },
    });
  });

  it.each(["in_progress", "review", "done"] as const)("refuse en statut %s", (status) => {
    expect(updateTask(base({ status }), { title: "x" }, 9)).toMatchObject({
      ok: false,
      error: { code: "task_not_editable" },
    });
  });
});

describe("assignTask", () => {
  const backlog = (override: Partial<Task> = {}) =>
    base({ status: "backlog", agentId: null, ...override });

  it("affecter un agent à une tâche du backlog la passe à faire", () => {
    expect(value(assignTask(backlog(), ada, 5))).toMatchObject({
      status: "todo",
      agentId: "a1",
      updatedAt: 5,
    });
  });

  it("désaffecter une tâche à faire la renvoie dans le backlog", () => {
    expect(value(assignTask(base(), null, 6))).toMatchObject({
      status: "backlog",
      agentId: null,
      updatedAt: 6,
    });
  });

  it("changer d'agent d'une tâche à faire la laisse à faire", () => {
    expect(value(assignTask(base(), { id: "a2", officeId: "o1" }, 6))).toMatchObject({
      status: "todo",
      agentId: "a2",
    });
  });

  it("affecter depuis le backlog refuse un agent d'un autre bureau", () => {
    expect(assignTask(backlog(), { id: "a2", officeId: "o2" }, 5)).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
  });

  it("désaffecter une tâche déjà dans le backlog est refusé avec un message clair", () => {
    const refused = assignTask(backlog(), null, 5);
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid_transition" } });
    expect(!refused.ok && refused.error.message).toMatch(/backlog/i);
  });

  it("refuse de retirer ou changer l'agent d'une tâche en cours (task_in_progress, message clair)", () => {
    const running = base({ status: "in_progress", attempt: { id: "att", claimedAt: 1 } });
    for (const agent of [null, ada]) {
      const refused = assignTask(running, agent, 5);
      expect(refused).toMatchObject({ ok: false, error: { code: "task_in_progress" } });
      expect(!refused.ok && refused.error.message).toMatch(/en cours/);
    }
  });

  it("refuse un agent d'un autre bureau", () => {
    expect(assignTask(base(), { id: "a2", officeId: "o2" }, 5)).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
  });

  it("refuse de changer l'agent d'une tâche dont la réservation est active", () => {
    const claimed = base({ attempt: { id: "att-1", claimedAt: 5 } });
    expect(assignTask(claimed, null, 6)).toMatchObject({ error: { code: "task_claimed" } });
    expect(assignTask(claimed, ada, 6).ok).toBe(false);
    expect(assignTask(claimed, null, 5 + DISPATCH_LEASE_MS).ok).toBe(true);
  });

  it("refuse de changer l'agent d'une tâche qui tourne déjà ailleurs", () => {
    const elsewhere = base({ failure: { kind: "running_elsewhere", message: "m", since: 100 } });
    expect(assignTask(elsewhere, null, 6)).toMatchObject({ error: { code: "task_in_progress" } });
  });

  describe("l'échec de l'ancien agent ne suit pas la tâche vers un nouvel agent", () => {
    const bob = { id: "a2", officeId: "o1", kind: "hired" as const };
    const failures: Task["failure"][] = [
      { kind: "failed", reason: "max_turns", message: "trop long" },
      { kind: "lost", message: "perdue", attemptId: "att-old" },
      { kind: "rejected", reason: "agent_busy", message: "occupé" },
    ];

    it.each(failures)("désaffecter puis affecter à Bob efface le motif %o", (failure) => {
      const failed = base({ failure, attempt: { id: "att-old", claimedAt: 1 } });
      const unassigned = value(assignTask(failed, null, 100_000));
      expect(unassigned).toMatchObject({ status: "backlog", agentId: null, failure: null });
      expect(unassigned.attempt).toBeNull();
      const reassigned = value(assignTask(unassigned, bob, 100_001));
      expect(reassigned).toMatchObject({ status: "todo", agentId: "a2", failure: null });
      const offices = [{ id: "o1", workingDirectory: "open-space" }];
      expect(selectDispatchable([reassigned], [bob], offices, 5, 100_002)).toEqual([reassigned]);
    });

    it("changer d'agent d'une tâche à faire en échec efface le motif et la réservation expirée", () => {
      const failed = base({
        failure: failures[0] ?? null,
        attempt: { id: "att-old", claimedAt: 1 },
      });
      const changed = value(assignTask(failed, bob, 100_000));
      expect(changed).toMatchObject({ agentId: "a2", failure: null, attempt: null });
    });

    it("réaffecter le même agent garde son motif", () => {
      const failed = base({ failure: failures[0] ?? null });
      expect(value(assignTask(failed, ada, 6)).failure).toEqual(failures[0]);
    });
  });

  it("refuse en relecture ou terminée (task_not_editable)", () => {
    expect(assignTask(base({ status: "review" }), ada, 5)).toMatchObject({
      error: { code: "task_not_editable" },
    });
    expect(assignTask(base({ status: "done" }), null, 5).ok).toBe(false);
  });
});

describe("ensureTaskDeletable", () => {
  it("refuse une tâche en cours", () => {
    expect(ensureTaskDeletable(base({ status: "in_progress" }), 10)).toMatchObject({
      error: { code: "task_in_progress" },
    });
  });
  it.each(["backlog", "todo", "review", "done"] as const)("accepte en statut %s", (status) => {
    expect(ensureTaskDeletable(base({ status }), 10).ok).toBe(true);
  });
  it("refuse une tâche dont la réservation est active (elle peut déjà tourner sur le bridge)", () => {
    const claimed = base({ attempt: { id: "att-1", claimedAt: 10 } });
    expect(ensureTaskDeletable(claimed, 10 + DISPATCH_LEASE_MS - 1)).toMatchObject({
      error: { code: "task_claimed" },
    });
  });
  it("accepte une tâche dont la réservation a expiré", () => {
    const claimed = base({ attempt: { id: "att-1", claimedAt: 10 } });
    expect(ensureTaskDeletable(claimed, 10 + DISPATCH_LEASE_MS).ok).toBe(true);
  });
  it("refuse une tâche qui tourne déjà ailleurs", () => {
    const elsewhere = base({ failure: { kind: "running_elsewhere", message: "m", since: 100 } });
    expect(ensureTaskDeletable(elsewhere, 10)).toMatchObject({
      error: { code: "task_in_progress" },
    });
  });
});

const ATT = "att-1";
const failures = {
  failed: { kind: "failed", reason: "max_turns", message: "m" },
  lost: { kind: "lost", message: LOST_SESSION_MESSAGE },
  rejectedBlocking: { kind: "rejected", reason: "invalid_working_directory", message: "m" },
} as const;
const running = (override: Partial<Task> = {}) =>
  base({ status: "in_progress", attempt: { id: ATT, claimedAt: 5 }, ...override });
const reserved = (override: Partial<Task> = {}) =>
  base({ attempt: { id: ATT, claimedAt: 5 }, ...override });

describe("machine à états", () => {
  it("claim : réserve une tâche à faire avec un agent (tentative et date)", () => {
    expect(value(claimTask(base(), ATT, 20))).toMatchObject({
      status: "todo",
      attempt: { id: ATT, claimedAt: 20 },
      updatedAt: 20,
    });
  });

  it("claim refuse une tâche sans agent, hors todo ou déjà réservée (réservation active)", () => {
    expect(claimTask(base({ agentId: null }), ATT, 1)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(claimTask(base({ status: "in_progress" }), ATT, 1).ok).toBe(false);
    expect(claimTask(reserved(), "autre", 6).ok).toBe(false);
  });

  it("claim reprend une réservation expirée", () => {
    expect(value(claimTask(reserved(), "autre", 5 + DISPATCH_LEASE_MS))).toMatchObject({
      attempt: { id: "autre", claimedAt: 5 + DISPATCH_LEASE_MS },
    });
  });

  it("start : todo réservée → in_progress sous la tentative réservée, efface les traces précédentes", () => {
    const previous = base({
      result: "ancien",
      resultTruncated: true,
      usage,
      failure: { kind: "rejected", reason: "agent_busy", message: "m" },
      attempt: { id: ATT, claimedAt: 5 },
    });
    expect(value(startTask(previous, ada, ATT, 20))).toMatchObject({
      status: "in_progress",
      result: null,
      resultTruncated: false,
      usage: null,
      failure: null,
      attempt: { id: ATT, claimedAt: 20 },
      updatedAt: 20,
    });
  });

  it("start exige un agent affecté et identique, et le statut todo", () => {
    expect(startTask(reserved({ agentId: null }), ada, ATT, 2)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(startTask(reserved(), { id: "a2", officeId: "o1" }, ATT, 2).ok).toBe(false);
    expect(startTask(running(), ada, ATT, 2).ok).toBe(false);
  });

  it("start refuse un agent absent ou qui n'est plus dans le bureau de la tâche", () => {
    expect(startTask(reserved(), null, ATT, 2)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(startTask(reserved(), { id: "a1", officeId: "o2" }, ATT, 2)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(startTask(reserved(), { id: "a1", officeId: null }, ATT, 2).ok).toBe(false);
  });

  describe("start : seulement pour une tâche réservée ou qui tourne ailleurs", () => {
    it("refuse une tâche sans réservation (aucune tentative)", () => {
      expect(startTask(base(), ada, ATT, 2)).toMatchObject({
        error: { code: "invalid_transition" },
      });
    });

    it("refuse la tentative d'un échec relayé, même sans réservation", () => {
      const failed = base({ failure: failures.failed });
      expect(startTask(failed, ada, ATT, 2).ok).toBe(false);
    });

    it("refuse un refus définitif, une tentative perdue d'une autre tentative", () => {
      expect(startTask(base({ failure: failures.rejectedBlocking }), ada, ATT, 2).ok).toBe(false);
      const lost = base({ failure: { ...failures.lost, attemptId: "ancienne" } });
      expect(startTask(lost, ada, ATT, 2).ok).toBe(false);
      expect(startTask(base({ failure: failures.lost }), ada, ATT, 2).ok).toBe(false);
    });

    it("refuse la tentative d'une autre réservation (started périmé : on n'écrase pas la plus récente)", () => {
      expect(startTask(reserved(), ada, "ancienne", 2)).toMatchObject({
        error: { code: "invalid_transition" },
      });
    });

    it("lost reste récupérable par la tentative qui était perdue (elle tournait en réalité)", () => {
      const lost = value(loseTask(running(), 90));
      expect(lost.failure).toEqual({
        kind: "lost",
        message: LOST_SESSION_MESSAGE,
        attemptId: ATT,
      });
      expect(value(startTask(lost, ada, ATT, 100))).toMatchObject({
        status: "in_progress",
        failure: null,
        attempt: { id: ATT, claimedAt: 100 },
      });
    });

    it("scénario deux onglets : started(X), failed(X), started(X) tardif → reste failed", () => {
      const failInput = {
        agentId: "a1",
        attemptId: ATT,
        reason: "max_turns" as const,
        message: "m",
        usage: null,
      };
      const started = value(startTask(reserved(), ada, ATT, 10));
      const failed = value(failTask(started, failInput, 20));
      expect(startTask(failed, ada, ATT, 30).ok).toBe(false);
    });

    it("started(X) tardif après une réservation Y est ignoré ; started(Y) puis completed(Y) s'appliquent", () => {
      const done = { agentId: "a1", attemptId: "Y", result: "ok", resultTruncated: false, usage };
      const claimedY = reserved({ attempt: { id: "Y", claimedAt: 40 } });
      expect(startTask(claimedY, ada, ATT, 41).ok).toBe(false);
      const startedY = value(startTask(claimedY, ada, "Y", 42));
      expect(startedY).toMatchObject({ status: "in_progress", attempt: { id: "Y" } });
      expect(value(completeTask(startedY, done, 50)).status).toBe("review");
    });
  });

  it("complete : in_progress → review avec résultat et consommation, tentative effacée", () => {
    const done = value(
      completeTask(
        running(),
        { agentId: "a1", attemptId: ATT, result: "ok", resultTruncated: false, usage },
        30,
      ),
    );
    expect(done).toMatchObject({
      status: "review",
      result: "ok",
      resultTruncated: false,
      usage,
      attempt: null,
      updatedAt: 30,
    });
  });

  it("complete tronque le résultat à 8 000 caractères et le signale", () => {
    expect(MAX_TASK_RESULT_LENGTH).toBe(8000);
    const done = value(
      completeTask(
        running(),
        { agentId: "a1", attemptId: ATT, result: "x".repeat(8001), resultTruncated: false, usage },
        30,
      ),
    );
    expect(done.result).toHaveLength(8000);
    expect(done.resultTruncated).toBe(true);
  });

  it("complete conserve l'indicateur de troncature du bridge", () => {
    const done = value(
      completeTask(
        running(),
        { agentId: "a1", attemptId: ATT, result: "x", resultTruncated: true, usage },
        30,
      ),
    );
    expect(done.resultTruncated).toBe(true);
  });

  it("complete refuse une consommation invalide, un autre agent ou une autre tentative", () => {
    const input = { agentId: "a1", attemptId: ATT, result: "x", resultTruncated: false, usage };
    expect(
      completeTask(running(), { ...input, usage: { ...usage, costUsd: -1 } }, 1),
    ).toMatchObject({ error: { code: "invalid", field: "usage" } });
    expect(
      completeTask(running(), { ...input, usage: { ...usage, numTurns: Number.NaN } }, 1).ok,
    ).toBe(false);
    expect(
      completeTask(running(), { ...input, usage: { ...usage, durationMs: Infinity } }, 1).ok,
    ).toBe(false);
    expect(completeTask(running(), { ...input, agentId: "a2" }, 1)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(completeTask(running(), { ...input, attemptId: "ancienne" }, 1)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(completeTask(base(), input, 1).ok).toBe(false);
  });

  it("complete accepte une tâche réservée encore à faire (démarrage jamais relayé)", () => {
    const input = { agentId: "a1", attemptId: ATT, result: "x", resultTruncated: false, usage };
    expect(value(completeTask(reserved(), input, 1))).toMatchObject({
      status: "review",
      attempt: null,
    });
  });

  it("complete refuse une tâche en relecture ou terminée (fin rejouée)", () => {
    const input = { agentId: "a1", attemptId: ATT, result: "x", resultTruncated: false, usage };
    expect(completeTask(reserved({ status: "review" }), input, 1).ok).toBe(false);
    expect(completeTask(reserved({ status: "done" }), input, 1).ok).toBe(false);
  });

  it("fail : in_progress → todo avec échec (message tronqué) et consommation, tentative effacée", () => {
    const failed = value(
      failTask(
        running(),
        { agentId: "a1", attemptId: ATT, reason: "max_turns", message: "m".repeat(9000), usage },
        40,
      ),
    );
    expect(failed).toMatchObject({ status: "todo", usage, attempt: null, updatedAt: 40 });
    expect(failed.failure).toMatchObject({ kind: "failed", reason: "max_turns" });
    expect(failed.failure?.message).toHaveLength(8000);
  });

  it("fail sans consommation, refuse une consommation invalide, un autre agent ou une autre tentative", () => {
    const input = {
      agentId: "a1",
      attemptId: ATT,
      reason: "interrupted" as const,
      message: "stop",
      usage: null,
    };
    expect(value(failTask(running(), input, 1)).usage).toBeNull();
    expect(
      failTask(running(), { ...input, usage: { ...usage, inputTokens: -1 } }, 1),
    ).toMatchObject({ error: { field: "usage" } });
    expect(failTask(running(), { ...input, agentId: "a2" }, 1).ok).toBe(false);
    expect(failTask(running(), { ...input, attemptId: "ancienne" }, 1).ok).toBe(false);
    expect(failTask(base(), input, 1).ok).toBe(false);
  });

  it("fail accepte une tâche réservée encore à faire (démarrage jamais relayé)", () => {
    const input = {
      agentId: "a1",
      attemptId: ATT,
      reason: "execution_error" as const,
      message: "boum",
      usage: null,
    };
    expect(value(failTask(reserved(), input, 1))).toMatchObject({
      status: "todo",
      attempt: null,
      failure: { kind: "failed", reason: "execution_error" },
    });
  });

  it("reject : todo → todo avec échec « rejected », réservation effacée", () => {
    const rejected = value(
      rejectTask(
        reserved(),
        { agentId: "a1", attemptId: ATT, reason: "agent_busy", message: "occupé" },
        50,
      ),
    );
    expect(rejected).toMatchObject({
      status: "todo",
      failure: { kind: "rejected", reason: "agent_busy", message: "occupé" },
      attempt: null,
      updatedAt: 50,
    });
  });

  it("reject refuse un second relais du même refus (la réservation est déjà effacée)", () => {
    const input = { agentId: "a1", attemptId: ATT, reason: "agent_busy" as const, message: "o" };
    const rejected = value(rejectTask(reserved(), input, 50));
    expect(rejectTask(rejected, input, 51)).toMatchObject({
      error: { code: "invalid_transition" },
    });
  });

  it("reject task_already_running : la tâche tourne ailleurs (running_elsewhere), réservation effacée", () => {
    const input = {
      agentId: "a1",
      attemptId: ATT,
      reason: "task_already_running" as const,
      message: "déjà",
    };
    const rejected = value(rejectTask(reserved(), input, 50));
    expect(rejected).toMatchObject({
      status: "todo",
      attempt: null,
      failure: { kind: "running_elsewhere", since: 50 },
    });
    expect(isRunningElsewhere(rejected)).toBe(true);
    // Même avec un échec antérieur : l'état « ailleurs » prime.
    const previous = reserved({ failure: { kind: "failed", reason: "max_turns", message: "m" } });
    expect(value(rejectTask(previous, input, 50)).failure).toMatchObject({
      kind: "running_elsewhere",
    });
  });

  it("reject refuse un autre agent, une autre tentative, un autre statut", () => {
    const input = { agentId: "a1", attemptId: ATT, reason: "agent_busy" as const, message: "o" };
    expect(rejectTask(reserved(), { ...input, agentId: "a2" }, 1).ok).toBe(false);
    expect(rejectTask(reserved(), { ...input, attemptId: "ancienne" }, 1).ok).toBe(false);
    expect(rejectTask(base(), input, 1).ok).toBe(false);
    expect(rejectTask(running(), input, 1).ok).toBe(false);
  });

  it("reject tronque le message", () => {
    const rejected = value(
      rejectTask(
        reserved(),
        { agentId: "a1", attemptId: ATT, reason: "agent_busy", message: "m".repeat(9000) },
        1,
      ),
    );
    expect(rejected.failure?.message).toHaveLength(8000);
  });

  it("approve : review → done, terminal", () => {
    const done = value(approveTask(base({ status: "review", result: "r" }), 60));
    expect(done).toMatchObject({ status: "done", result: "r", updatedAt: 60 });
    expect(approveTask(done, 61)).toMatchObject({ error: { code: "invalid_transition" } });
    expect(reworkTask(done, ada, 61).ok).toBe(false);
    expect(resetTask(done, 61).ok).toBe(false);
  });

  it("approve refuse hors de review", () => {
    expect(approveTask(base(), 1).ok).toBe(false);
  });

  it("approve efface le retour de relecture", () => {
    expect(
      value(approveTask(base({ status: "review", result: "r", feedback: "Reprends" }), 60)),
    ).toMatchObject({ status: "done", feedback: null });
  });

  it("rework : review → todo en conservant le résultat", () => {
    expect(value(reworkTask(base({ status: "review", result: "r" }), ada, 70))).toMatchObject({
      status: "todo",
      result: "r",
      agentId: "a1",
      updatedAt: 70,
    });
    expect(reworkTask(base(), ada, 1)).toMatchObject({ error: { code: "invalid_transition" } });
  });

  it("rework renvoie la tâche dans le backlog quand l'agent a quitté le bureau de la tâche", () => {
    const review = base({ status: "review", result: "r" });
    expect(value(reworkTask(review, { id: "a1", officeId: "o2" }, 70))).toMatchObject({
      status: "backlog",
      result: "r",
      agentId: null,
    });
    for (const agent of [{ id: "a1", officeId: null }, null]) {
      expect(value(reworkTask(review, agent, 70))).toMatchObject({
        status: "backlog",
        agentId: null,
      });
    }
  });

  it("rework d'une tâche sans agent la renvoie dans le backlog", () => {
    const review = base({ status: "review", agentId: null });
    expect(value(reworkTask(review, null, 70))).toMatchObject({
      status: "backlog",
      agentId: null,
    });
  });

  describe("résultat relu (reviewedResult)", () => {
    const review = (override: Partial<Task> = {}) =>
      base({ status: "review", result: "r", resultTruncated: true, ...override });
    const rerun = (todo: Task) => value(startTask(value(claimTask(todo, ATT, 71)), ada, ATT, 72));

    it("rework copie le résultat relu (et sa troncature) quand il y a un retour", () => {
      expect(value(reworkTask(review(), ada, 70, "Reprends"))).toMatchObject({
        feedback: "Reprends",
        reviewedResult: "r",
        reviewedResultTruncated: true,
      });
    });

    it("sans retour : rien à commenter, pas de résultat relu", () => {
      expect(value(reworkTask(review(), ada, 70))).toMatchObject({
        feedback: null,
        reviewedResult: null,
        reviewedResultTruncated: false,
      });
    });

    it("le résultat relu survit au démarrage, à la remise à faire et à la perte", () => {
      const started = rerun(value(reworkTask(review(), ada, 70, "Reprends")));
      expect(started).toMatchObject({ result: null, reviewedResult: "r" });
      expect(value(resetTask(started, 73)).reviewedResult).toBe("r");
      expect(value(loseTask(started, 74)).reviewedResult).toBe("r");
    });

    it("la fin d'une session remplace result, reviewedResult reste jusqu'au rework suivant", () => {
      const started = rerun(value(reworkTask(review(), ada, 70, "Reprends")));
      const done = value(
        completeTask(
          started,
          { agentId: "a1", attemptId: ATT, result: "r2", resultTruncated: false, usage },
          73,
        ),
      );
      expect(done).toMatchObject({ result: "r2", reviewedResult: "r" });
      expect(value(reworkTask(done, ada, 74, "Encore"))).toMatchObject({ reviewedResult: "r2" });
    });

    it("approve l'efface en même temps que le retour", () => {
      const done = value(
        approveTask(review({ feedback: "Reprends", reviewedResult: "avant" }), 60),
      );
      expect(done).toMatchObject({
        feedback: null,
        reviewedResult: null,
        reviewedResultTruncated: false,
      });
    });
  });

  describe("rework avec un retour de relecture (feedback)", () => {
    const review = () => base({ status: "review", result: "r" });

    it("conserve le retour (rogné) sur la tâche", () => {
      expect(value(reworkTask(review(), ada, 70, "  Ajoute des tests.  "))).toMatchObject({
        status: "todo",
        feedback: "Ajoute des tests.",
        result: "r",
      });
    });

    it("sans retour (absent ou blanc) : feedback null", () => {
      expect(value(reworkTask(review(), ada, 70)).feedback).toBeNull();
      expect(value(reworkTask(review(), ada, 70, "  \n ")).feedback).toBeNull();
    });

    it("le retour du rework suivant remplace le précédent (même sans retour)", () => {
      const again = base({ status: "review", result: "r2", feedback: "Ancien" });
      expect(value(reworkTask(again, ada, 71, "Nouveau")).feedback).toBe("Nouveau");
      expect(value(reworkTask(again, ada, 71)).feedback).toBeNull();
    });

    it("accepte 2 000 caractères, refuse 2 001 (invalid, champ feedback)", () => {
      expect(reworkTask(review(), ada, 70, "x".repeat(2000)).ok).toBe(true);
      expect(reworkTask(review(), ada, 70, "x".repeat(2001))).toMatchObject({
        ok: false,
        error: { code: "invalid", field: "feedback" },
      });
    });

    it("le retour survit au démarrage et à la fin de la session, jusqu'à la validation", () => {
      const todo = value(reworkTask(review(), ada, 70, "Reprends"));
      const reserved = value(claimTask(todo, ATT, 71));
      const started = value(startTask(reserved, ada, ATT, 72));
      expect(started.feedback).toBe("Reprends");
      const done = value(
        completeTask(
          started,
          { agentId: "a1", attemptId: ATT, result: "r3", resultTruncated: false, usage },
          73,
        ),
      );
      expect(done).toMatchObject({ status: "review", feedback: "Reprends" });
      expect(value(approveTask(done, 74)).feedback).toBeNull();
    });
  });

  describe("tâche du backlog : transitions interdites", () => {
    const backlog = () => base({ status: "backlog", agentId: null });
    const forbiddenWith = (result: Result<unknown, { message: string }>) => {
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_transition" } });
      expect(!result.ok && result.error.message).toMatch(/backlog/i);
    };

    it("ne peut être ni réservée, ni démarrée, ni terminée, ni en échec, ni refusée", () => {
      forbiddenWith(claimTask(backlog(), ATT, 1));
      forbiddenWith(startTask(backlog(), ada, ATT, 1));
      const input = { agentId: "a1", attemptId: ATT };
      forbiddenWith(
        completeTask(backlog(), { ...input, result: "r", resultTruncated: false, usage }, 1),
      );
      forbiddenWith(
        failTask(backlog(), { ...input, reason: "max_turns", message: "m", usage: null }, 1),
      );
      forbiddenWith(rejectTask(backlog(), { ...input, reason: "agent_busy", message: "m" }, 1));
    });

    it("ne peut être ni validée, ni redemandée, ni remise à faire, ni relancée, ni perdue", () => {
      forbiddenWith(approveTask(backlog(), 1));
      forbiddenWith(reworkTask(backlog(), ada, 1, "retour"));
      forbiddenWith(resetTask(backlog(), 1));
      forbiddenWith(retryTask(backlog(), 1));
      forbiddenWith(loseTask(backlog(), 1));
    });
  });

  it("reset : in_progress → todo seulement, tentative effacée", () => {
    expect(value(resetTask(running(), 80))).toMatchObject({
      status: "todo",
      attempt: null,
      updatedAt: 80,
    });
    expect(resetTask(base(), 1)).toMatchObject({ error: { code: "invalid_transition" } });
    expect(resetTask(base({ status: "review" }), 1).ok).toBe(false);
  });

  it("lose : in_progress → todo, tentative effacée, échec « lost » avec message français", () => {
    expect(LOST_SESSION_MESSAGE).toBe("Ordinateur déconnecté : la session a été perdue.");
    expect(value(loseTask(running(), 90))).toMatchObject({
      status: "todo",
      attempt: null,
      failure: { kind: "lost", message: LOST_SESSION_MESSAGE, attemptId: ATT },
      updatedAt: 90,
    });
    expect(loseTask(base(), 1)).toMatchObject({ error: { code: "invalid_transition" } });
    expect(loseTask(base({ status: "review" }), 1).ok).toBe(false);
  });

  describe("retry : efface le motif d'un échec qui bloque la répartition", () => {
    it.each(Object.entries(failures))("accepte un motif %s", (_name, failure) => {
      expect(value(retryTask(base({ failure }), 100))).toMatchObject({
        status: "todo",
        failure: null,
        updatedAt: 100,
      });
    });

    it("refuse une tâche sans motif, un refus passager ou un autre statut", () => {
      expect(retryTask(base(), 1)).toMatchObject({ error: { code: "invalid_transition" } });
      expect(
        retryTask(base({ failure: { kind: "rejected", reason: "agent_busy", message: "m" } }), 1)
          .ok,
      ).toBe(false);
      expect(retryTask(base({ status: "review", failure: failures.failed }), 1).ok).toBe(false);
    });
  });

  it("classe les motifs : bloquant (failed, lost, refus non passager) ou passager", () => {
    expect(isBlockingFailure(failures.failed)).toBe(true);
    expect(isBlockingFailure({ kind: "lost", message: "m" })).toBe(true);
    expect(
      isBlockingFailure({ kind: "rejected", reason: "task_already_running", message: "m" }),
    ).toBe(true);
    expect(isBlockingFailure({ kind: "rejected", reason: "agent_busy", message: "m" })).toBe(false);
    expect(
      isTransientRejection({ kind: "rejected", reason: "capacity_reached", message: "m" }),
    ).toBe(true);
    expect(isTransientRejection(failures.failed)).toBe(false);
  });

  it("limite d'utilisation atteinte (#15) : une remise en attente, pas un échec bloquant", () => {
    const paused = { kind: "failed", reason: "usage_limit", message: "limite" } as const;
    expect(isBlockingFailure(paused)).toBe(false);
    expect(isTransientRejection(paused)).toBe(false);
    expect(isUsageLimitPause(paused)).toBe(true);
    expect(isUsageLimitPause(failures.failed)).toBe(false);
  });

  it("Claude non connecté (#216) : un échec bloquant, pas une pause comme la limite d'utilisation", () => {
    const signedOut = { kind: "failed", reason: "not_signed_in", message: "déconnecté" } as const;
    expect(isUsageLimitPause(signedOut)).toBe(false);
    expect(isBlockingFailure(signedOut)).toBe(true);
    expect(isTransientRejection(signedOut)).toBe(false);
  });

  it("limite d'utilisation : la tâche remise en attente est de nouveau démarrable et répartissable", () => {
    const failed = value(
      failTask(
        running(),
        { agentId: "a1", attemptId: ATT, reason: "usage_limit", message: "limite", usage: null },
        40,
      ),
    );
    expect(failed).toMatchObject({ status: "todo", failure: { reason: "usage_limit" } });
    const claimed = value(claimTask(failed, "att-2", 50));
    expect(startTask(claimed, { id: "a1", officeId: "o1" }, "att-2", 60).ok).toBe(true);
  });

  describe("isSessionLost : délai de grâce de la réconciliation", () => {
    const alive = [{ taskId: "t1", attemptId: ATT }];
    it("une tâche vivante côté bridge n'est jamais perdue", () => {
      expect(isSessionLost(running(), alive, 5 + 10 * RECONCILE_GRACE_MS)).toBe(false);
    });
    it("absente du bridge mais dans le délai de grâce : pas perdue", () => {
      expect(RECONCILE_GRACE_MS).toBe(10_000);
      expect(isSessionLost(running(), [], 5 + RECONCILE_GRACE_MS)).toBe(false);
    });
    it("absente du bridge au-delà du délai : perdue", () => {
      expect(isSessionLost(running(), [], 5 + RECONCILE_GRACE_MS + 1)).toBe(true);
    });
    it("même taskId mais autre tentative côté bridge : perdue", () => {
      expect(
        isSessionLost(
          running(),
          [{ taskId: "t1", attemptId: "autre" }],
          5 + RECONCILE_GRACE_MS + 1,
        ),
      ).toBe(true);
    });
    it("sans tentative enregistrée, l'ancienneté se mesure à updatedAt", () => {
      const legacy = base({ status: "in_progress", updatedAt: 100 });
      expect(isSessionLost(legacy, [], 100 + RECONCILE_GRACE_MS)).toBe(false);
      expect(isSessionLost(legacy, [], 100 + RECONCILE_GRACE_MS + 1)).toBe(true);
    });
    it("seule une tâche en cours peut être perdue", () => {
      expect(isSessionLost(reserved(), [], 1_000_000)).toBe(false);
    });
  });
});

describe("tâche qui tourne déjà ailleurs (running_elsewhere)", () => {
  const elsewhere = (override: Partial<Task> = {}) =>
    base({
      failure: { kind: "running_elsewhere", message: "m", since: 100 },
      updatedAt: 100,
      ...override,
    });
  const done = {
    agentId: "a1",
    attemptId: "attempt-reelle",
    result: "ok",
    resultTruncated: false,
    usage,
  };

  it("est un motif bloquant : jamais répartissable, et pas relançable à la main", () => {
    expect(isBlockingFailure({ kind: "running_elsewhere", message: "m", since: 100 })).toBe(true);
    expect(retryTask(elsewhere(), 200)).toMatchObject({ error: { code: "invalid_transition" } });
  });

  it("task.completed d'une autre tentative est accepté : on adopte la tentative réelle", () => {
    const completed = value(completeTask(elsewhere(), done, 200));
    expect(completed).toMatchObject({ status: "review", result: "ok", attempt: null });
  });

  it("task.completed efface le motif « tourne ailleurs » : redemandée, la tâche est répartissable", () => {
    const completed = value(completeTask(elsewhere(), done, 200));
    expect(completed.failure).toBeNull();
    const reworked = value(reworkTask(completed, ada, 300, "Plus court."));
    expect(reworked).toMatchObject({ status: "todo", failure: null });
    expect(isRunningElsewhere(reworked)).toBe(false);
    expect(
      selectDispatchable(
        [reworked],
        [ada],
        [{ id: "o1", workingDirectory: "open-space" }],
        5,
        400_000,
      ),
    ).toHaveLength(1);
  });

  it("task.failed d'une autre tentative est accepté", () => {
    const failed = value(
      failTask(
        elsewhere(),
        {
          agentId: "a1",
          attemptId: "attempt-reelle",
          reason: "max_turns",
          message: "m",
          usage: null,
        },
        200,
      ),
    );
    expect(failed).toMatchObject({
      status: "todo",
      failure: { kind: "failed", reason: "max_turns" },
      attempt: null,
    });
  });

  it("task.started d'une autre tentative est adopté (en cours, motif effacé)", () => {
    expect(value(startTask(elsewhere(), ada, "attempt-reelle", 200))).toMatchObject({
      status: "in_progress",
      failure: null,
      attempt: { id: "attempt-reelle", claimedAt: 200 },
    });
  });

  it("refuse la fin d'un autre agent", () => {
    expect(completeTask(elsewhere(), { ...done, agentId: "a2" }, 200).ok).toBe(false);
  });

  it("une tâche ordinaire (sans motif) refuse toujours la fin d'une autre tentative", () => {
    expect(completeTask(reserved(), done, 200).ok).toBe(false);
  });

  describe("réconciliation", () => {
    it("perdue si aucune session de la tâche n'est vivante après le délai de grâce", () => {
      expect(isSessionLost(elsewhere(), [], 100 + RECONCILE_GRACE_MS + 1)).toBe(true);
      expect(isSessionLost(elsewhere(), [], 100 + RECONCILE_GRACE_MS)).toBe(false);
    });
    it("le délai de grâce se mesure depuis le refus (since), pas depuis updatedAt", () => {
      const touched = elsewhere({ updatedAt: 100 + 5 * RECONCILE_GRACE_MS });
      expect(isSessionLost(touched, [], 100 + RECONCILE_GRACE_MS + 1)).toBe(true);
      const recent = elsewhere({
        failure: { kind: "running_elsewhere", message: "m", since: 1_000 },
        updatedAt: 0,
      });
      expect(isSessionLost(recent, [], 1_000 + RECONCILE_GRACE_MS)).toBe(false);
    });
    it("vivante (quelle que soit la tentative) : pas perdue", () => {
      expect(
        isSessionLost(
          elsewhere(),
          [{ taskId: "t1", attemptId: "autre" }],
          100 + 10 * RECONCILE_GRACE_MS,
        ),
      ).toBe(false);
    });
    it("loseTask la remet à faire avec l'échec « lost »", () => {
      expect(value(loseTask(elsewhere(), 300))).toMatchObject({
        status: "todo",
        attempt: null,
        failure: { kind: "lost", message: LOST_SESSION_MESSAGE },
      });
    });
    it("une tâche à faire ordinaire n'est jamais perdue", () => {
      expect(isSessionLost(base(), [], 1_000_000)).toBe(false);
    });
  });
});

describe("validateTaskDraft : saisie d'une tâche (même règle que la création)", () => {
  it("rogne le titre et garde la description telle quelle", () => {
    expect(validateTaskDraft({ title: "  Page Tarifs  ", description: " détail " })).toEqual({
      ok: true,
      value: { title: "Page Tarifs", description: " détail " },
    });
  });

  it("refuse un titre vide ou fait d'espaces", () => {
    const result = validateTaskDraft({ title: "   ", description: "" });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid", field: "title" } });
  });

  it("refuse un titre trop long, accepte la borne", () => {
    expect(
      validateTaskDraft({ title: "x".repeat(MAX_TASK_TITLE_LENGTH + 1), description: "" }).ok,
    ).toBe(false);
    expect(
      validateTaskDraft({ title: "x".repeat(MAX_TASK_TITLE_LENGTH), description: "" }).ok,
    ).toBe(true);
  });

  it("refuse une description trop longue, accepte la borne", () => {
    const tooLong = validateTaskDraft({
      title: "T",
      description: "x".repeat(MAX_TASK_DESCRIPTION_LENGTH + 1),
    });
    expect(tooLong).toMatchObject({ ok: false, error: { field: "description" } });
    expect(
      validateTaskDraft({ title: "T", description: "x".repeat(MAX_TASK_DESCRIPTION_LENGTH) }).ok,
    ).toBe(true);
  });
});

describe("refus d'une commande invalide (#464)", () => {
  const failure = { kind: "rejected", reason: "invalid_command", message: "m" } as const;

  it("est bloquant : la tâche garde son motif et attend une relance", () => {
    expect(isTransientRejection(failure)).toBe(false);
    expect(isBlockingFailure(failure)).toBe(true);
  });
});
