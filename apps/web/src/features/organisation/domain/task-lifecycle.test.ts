import { describe, expect, it } from "vitest";
import type { TaskUsage } from "@open-space/shared/domain";
import { applyTaskLifecycleEvent, type TaskLifecycleEvent } from "./task-lifecycle";
import type { Task } from "./task";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0.01,
  durationMs: 100,
  numTurns: 1,
};

const ATT = "att-1";

const task = (override: Partial<Task> = {}): Task => ({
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

const reserved = (override: Partial<Task> = {}) =>
  task({ attempt: { id: ATT, claimedAt: 5 }, ...override });
const running = reserved({ status: "in_progress" });
const ada = { id: "a1", officeId: "o1" };
const ignored = { ok: true, value: { outcome: "ignored" } };

const started: TaskLifecycleEvent = {
  type: "started",
  taskId: "t1",
  agentId: "a1",
  attemptId: ATT,
};
const completed: TaskLifecycleEvent = {
  type: "completed",
  taskId: "t1",
  agentId: "a1",
  attemptId: ATT,
  result: "fini",
  resultTruncated: false,
  usage,
};
const failed: TaskLifecycleEvent = {
  type: "failed",
  taskId: "t1",
  agentId: "a1",
  attemptId: ATT,
  reason: "max_turns",
  message: "trop de tours",
  usage: null,
};
const rejected: TaskLifecycleEvent = {
  type: "rejected",
  taskId: "t1",
  agentId: "a1",
  attemptId: ATT,
  reason: "capacity_reached",
  message: "plein",
};

describe("applyTaskLifecycleEvent", () => {
  it("applique task.started, adopte la tentative et produit l'entrée de journal", () => {
    expect(applyTaskLifecycleEvent(reserved(), started, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { status: "in_progress", attempt: { id: ATT }, updatedAt: 9 },
        entry: { kind: "task.started", at: 9, taskId: "t1", agentId: "a1", officeId: "o1" },
      },
    });
  });

  it("ignore un task.started d'une autre tentative que la réservation (périmé : on n'écrase pas la réservation)", () => {
    const event = { ...started, attemptId: "autre" };
    expect(applyTaskLifecycleEvent(reserved(), event, 9, ada)).toEqual(ignored);
  });

  it("ignore un task.started pour une tâche sans réservation", () => {
    expect(applyTaskLifecycleEvent(task(), started, 9, ada)).toEqual(ignored);
  });

  it("deux onglets : started(X), failed(X), puis started(X) tardif → la tâche reste en échec", () => {
    const first = applyTaskLifecycleEvent(reserved(), started, 9, ada);
    if (!first.ok || first.value.outcome !== "applied") throw new Error("started refusé");
    const second = applyTaskLifecycleEvent(first.value.task, failed, 10, ada);
    if (!second.ok || second.value.outcome !== "applied") throw new Error("failed refusé");
    expect(applyTaskLifecycleEvent(second.value.task, started, 11, ada)).toEqual(ignored);
  });

  it("applique task.completed (tentative effacée)", () => {
    expect(applyTaskLifecycleEvent(running, completed, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { status: "review", result: "fini", usage, attempt: null },
        entry: { kind: "task.completed" },
      },
    });
  });

  it("applique task.failed (avec le motif dans le journal)", () => {
    expect(applyTaskLifecycleEvent(running, failed, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: {
          status: "todo",
          attempt: null,
          failure: { kind: "failed", reason: "max_turns" },
        },
        entry: { kind: "task.failed", message: expect.stringContaining("max_turns") },
      },
    });
  });

  it("applique task.rejected : réservation effacée, motif enregistré", () => {
    expect(applyTaskLifecycleEvent(reserved(), rejected, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { attempt: null, failure: { kind: "rejected", reason: "capacity_reached" } },
        entry: { kind: "task.rejected" },
      },
    });
  });

  it("task_already_running : réservation effacée, la tâche tourne ailleurs (running_elsewhere)", () => {
    const event: TaskLifecycleEvent = { ...rejected, reason: "task_already_running" } as const;
    const result = applyTaskLifecycleEvent(reserved(), event, 9, ada);
    expect(result).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { attempt: null, failure: { kind: "running_elsewhere" } },
      },
    });
  });

  it("applique le refus d'une commande invalide : motif conservé (#464)", () => {
    const event = { ...rejected, reason: "invalid_command" } as const;
    expect(applyTaskLifecycleEvent(reserved(), event, 9, ada)).toMatchObject({
      ok: true,
      value: {
        outcome: "applied",
        task: { attempt: null, failure: { kind: "rejected", reason: "invalid_command" } },
      },
    });
  });

  it("ignore le refus d'une commande invalide d'une tentative ancienne (#464)", () => {
    const current = reserved({ attempt: { id: "nouvelle", claimedAt: 9 } });
    const event = { ...rejected, reason: "invalid_command" } as const;
    expect(applyTaskLifecycleEvent(current, event, 10, ada)).toEqual(ignored);
  });

  it("ignore un doublon de démarrage (déjà en cours)", () => {
    const first = applyTaskLifecycleEvent(reserved(), started, 9, ada);
    if (!first.ok || first.value.outcome !== "applied") throw new Error("attendu : appliqué");
    expect(applyTaskLifecycleEvent(first.value.task, started, 10, ada)).toEqual(ignored);
  });

  it("ignore un second relais du même refus (doublon multi-onglets)", () => {
    const first = applyTaskLifecycleEvent(reserved(), rejected, 1, ada);
    if (!first.ok || first.value.outcome !== "applied") throw new Error("attendu : appliqué");
    expect(applyTaskLifecycleEvent(first.value.task, rejected, 2, ada)).toEqual(ignored);
  });

  it("ignore un second relais de la même fin (doublon multi-onglets)", () => {
    const first = applyTaskLifecycleEvent(running, completed, 1, ada);
    if (!first.ok || first.value.outcome !== "applied") throw new Error("attendu : appliqué");
    expect(applyTaskLifecycleEvent(first.value.task, completed, 2, ada)).toEqual(ignored);
    const lost = applyTaskLifecycleEvent(running, failed, 1, ada);
    if (!lost.ok || lost.value.outcome !== "applied") throw new Error("attendu : appliqué");
    expect(applyTaskLifecycleEvent(lost.value.task, failed, 2, ada)).toEqual(ignored);
  });

  it("ignore la fin d'une exécution ancienne (attemptId d'une autre tentative)", () => {
    const current = reserved({ status: "in_progress", attempt: { id: "nouvelle", claimedAt: 9 } });
    expect(applyTaskLifecycleEvent(current, completed, 10, ada)).toEqual(ignored);
    expect(applyTaskLifecycleEvent(current, failed, 10, ada)).toEqual(ignored);
    expect(
      applyTaskLifecycleEvent(
        reserved({ attempt: { id: "nouvelle", claimedAt: 9 } }),
        rejected,
        10,
        ada,
      ),
    ).toEqual(ignored);
  });

  it("ignore une fin pour une tâche sans tentative (remise à faire, session perdue)", () => {
    expect(applyTaskLifecycleEvent(task(), completed, 1, ada)).toEqual(ignored);
    expect(applyTaskLifecycleEvent(task(), failed, 1, ada)).toEqual(ignored);
    expect(applyTaskLifecycleEvent(task(), rejected, 1, ada)).toEqual(ignored);
  });

  it("accepte une fin depuis todo réservée (démarrage jamais relayé)", () => {
    expect(applyTaskLifecycleEvent(reserved(), completed, 9, ada)).toMatchObject({
      ok: true,
      value: { outcome: "applied", task: { status: "review", attempt: null } },
    });
    expect(applyTaskLifecycleEvent(reserved(), failed, 9, ada)).toMatchObject({
      ok: true,
      value: { outcome: "applied", task: { status: "todo", failure: { kind: "failed" } } },
    });
  });

  it("les tâches en relecture ou terminées ignorent les fins rejouées", () => {
    for (const status of ["review", "done"] as const) {
      const settled = reserved({ status });
      expect(applyTaskLifecycleEvent(settled, completed, 1, ada)).toEqual(ignored);
      expect(applyTaskLifecycleEvent(settled, failed, 1, ada)).toEqual(ignored);
      expect(applyTaskLifecycleEvent(settled, rejected, 1, ada)).toEqual(ignored);
    }
  });

  it("ignore un événement d'un autre agent", () => {
    expect(applyTaskLifecycleEvent(running, { ...completed, agentId: "a2" }, 1, ada)).toEqual(
      ignored,
    );
  });

  it("refuse une consommation invalide (événement malformé)", () => {
    const event: TaskLifecycleEvent = { ...completed, usage: { ...usage, costUsd: -1 } } as const;
    expect(applyTaskLifecycleEvent(running, event, 1, ada)).toMatchObject({
      ok: false,
      error: { code: "invalid", field: "usage" },
    });
  });

  it("ignore task.started quand l'agent n'est plus dans le bureau de la tâche", () => {
    expect(applyTaskLifecycleEvent(task(), started, 9, { id: "a1", officeId: "o2" })).toEqual(
      ignored,
    );
    expect(applyTaskLifecycleEvent(task(), started, 9, null)).toEqual(ignored);
  });
});
