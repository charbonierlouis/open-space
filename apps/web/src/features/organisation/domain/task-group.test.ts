import { describe, expect, it } from "vitest";
import {
  agentFixture,
  agentGroupFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import { ensureGroupDeletable } from "./agent-group";
import type { Result } from "./result";
import {
  assignTask,
  assignTaskToGroup,
  claimTask,
  createTask,
  failTask,
  loseTask,
  rejectTask,
  resetTask,
  retryTask,
  reworkTask,
  type Task,
} from "./task";
import { applyTaskLifecycleEvent, type TaskLifecycleEvent } from "./task-lifecycle";

// Tâche confiée à un groupe (#415) : création, affectation, échec, relance, revue et adoption.

const devs = agentGroupFixture({ id: "devs", memberIds: ["lea", "tom"] });
const lea = agentFixture({ id: "lea" });
const tom = agentFixture({ id: "tom" });
const draft = { title: "Écrire", description: "", officeId: "office-1" };
const creation = { id: "t1", now: 5 };
const taken = (override: Partial<Task> = {}): Task =>
  taskFixture({
    id: "t1",
    groupId: "devs",
    agentId: "lea",
    attempt: { id: "a1", claimedAt: 1 },
    ...override,
  });
const value = <T>(result: Result<T, unknown>): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
};
const usage = {
  inputTokens: 1,
  outputTokens: 1,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  costUsd: 0,
  durationMs: 1,
  numTurns: 1,
};

describe("créer et confier", () => {
  it("créée pour un groupe : à faire, sans agent", () => {
    expect(value(createTask(creation, draft, null, devs))).toMatchObject({
      status: "todo",
      agentId: null,
      groupId: "devs",
    });
    expect(value(createTask(creation, draft, null))).toMatchObject({
      status: "backlog",
      groupId: null,
    });
  });

  it("refuse un groupe vide ou d'un autre bureau", () => {
    const refused = (group: typeof devs) => [
      createTask(creation, draft, null, group),
      assignTaskToGroup(taskFixture({ status: "backlog", agentId: null }), group, 9),
    ];
    for (const result of refused({ ...devs, memberIds: [] })) {
      expect(result).toMatchObject({
        error: { code: "invalid", field: "groupId", message: expect.stringContaining("vide") },
      });
    }
    for (const result of refused({ ...devs, officeId: "office-2" })) {
      expect(result).toMatchObject({ error: { code: "unknown_reference", field: "groupId" } });
    }
  });

  it("confier au groupe retire l'agent, l'échec et la réservation expirée", () => {
    const task = taskFixture({
      failure: { kind: "failed", reason: "execution_error", message: "x" },
      attempt: { id: "vieux", claimedAt: -1e9 },
    });
    expect(value(assignTaskToGroup(task, devs, 9))).toMatchObject({
      status: "todo",
      agentId: null,
      groupId: "devs",
      failure: null,
      attempt: null,
      updatedAt: 9,
    });
  });

  it("confier à un agent précis quitte le groupe, même si c'est lui qui l'avait prise", () => {
    const failure = { kind: "failed", reason: "execution_error", message: "x" } as const;
    expect(value(assignTask(taken({ attempt: null, failure }), lea, 9))).toMatchObject({
      agentId: "lea",
      groupId: null,
      failure: null,
    });
  });

  it("désaffecter renvoie au backlog, sans agent ni groupe", () => {
    expect(value(assignTask(taken({ agentId: null, attempt: null }), null, 9))).toMatchObject({
      status: "backlog",
      agentId: null,
      groupId: null,
    });
  });

  it("une tâche en cours ou réservée ne change pas de destinataire", () => {
    expect(assignTaskToGroup(taken({ status: "in_progress" }), devs, 9)).toMatchObject({
      error: { code: "task_in_progress" },
    });
    expect(assignTaskToGroup(taken(), devs, 2)).toMatchObject({ error: { code: "task_claimed" } });
    expect(assignTaskToGroup(taken({ status: "review" }), devs, 9)).toMatchObject({
      error: { code: "task_not_editable" },
    });
  });

  it("la réservation fixe l'agent choisi ; sans agent choisi, elle est refusée", () => {
    const waiting = taken({ agentId: null, attempt: null });
    expect(value(claimTask(waiting, "a2", 9, "tom"))).toMatchObject({
      agentId: "tom",
      attempt: { id: "a2", claimedAt: 9 },
    });
    expect(claimTask(waiting, "a2", 9)).toMatchObject({ error: { code: "invalid_transition" } });
  });
});

describe("échec, relance, revue", () => {
  const event = { agentId: "lea", attemptId: "a1" };

  it("refus passager : retour au groupe ; refus définitif : garde l'agent", () => {
    const reject = (reason: "agent_busy" | "invalid_directory") =>
      value(rejectTask(taken(), { ...event, reason: reason as never, message: "x" }, 9));
    expect(reject("agent_busy")).toMatchObject({ agentId: null, groupId: "devs", attempt: null });
    expect(reject("invalid_directory")).toMatchObject({ agentId: "lea" });
  });

  it("limite d'utilisation : retour au groupe ; échec : garde l'agent jusqu'à « Relancer »", () => {
    const fail = (reason: "usage_limit" | "execution_error") =>
      value(
        failTask(
          taken({ status: "in_progress" }),
          { ...event, reason, message: "x", usage: null },
          9,
        ),
      );
    expect(fail("usage_limit")).toMatchObject({ agentId: null, status: "todo" });
    const failed = fail("execution_error");
    expect(failed).toMatchObject({ agentId: "lea" });
    expect(value(retryTask(failed, 10))).toMatchObject({
      agentId: null,
      groupId: "devs",
      failure: null,
    });
  });

  it("session perdue : garde l'agent jusqu'à « Relancer »", () => {
    const lost = value(loseTask(taken({ status: "in_progress" }), 9));
    expect(lost).toMatchObject({ agentId: "lea", failure: { kind: "lost" } });
    expect(value(retryTask(lost, 10))).toMatchObject({ agentId: null });
  });

  it("remise à faire par l'utilisateur : retour au groupe", () => {
    expect(value(resetTask(taken({ status: "in_progress" }), 9))).toMatchObject({
      agentId: null,
      status: "todo",
    });
  });

  it("retour de revue : même agent ; à faire sans agent s'il a quitté le bureau", () => {
    const reviewed = taken({ status: "review", attempt: null, result: "r" });
    expect(value(reworkTask(reviewed, lea, 9, "mieux"))).toMatchObject({
      status: "todo",
      agentId: "lea",
    });
    for (const gone of [null, { ...lea, officeId: "office-2" }]) {
      expect(value(reworkTask(reviewed, gone, 9))).toMatchObject({
        status: "todo",
        agentId: null,
        groupId: "devs",
      });
    }
  });

  it("une tâche confiée à un agent ne change pas de comportement", () => {
    const own = taken({ groupId: null });
    expect(
      value(rejectTask(own, { ...event, reason: "agent_busy", message: "x" }, 9)),
    ).toMatchObject({ agentId: "lea" });
    expect(value(reworkTask({ ...own, status: "review", attempt: null }, null, 9))).toMatchObject({
      status: "backlog",
      agentId: null,
    });
  });
});

describe("adoption : un autre membre fait tourner la tâche", () => {
  const elsewhere = taken({
    agentId: "tom",
    attempt: null,
    failure: { kind: "running_elsewhere", message: "x", since: 1 },
  });
  const apply = (task: Task, event: TaskLifecycleEvent, agent = lea) =>
    value(applyTaskLifecycleEvent(task, event, 9, agent));
  const by = { taskId: "t1", agentId: "lea", attemptId: "a1" };

  it("son démarrage lui rattache la tâche", () => {
    expect(apply(elsewhere, { type: "started", ...by })).toMatchObject({
      outcome: "applied",
      task: { status: "in_progress", agentId: "lea", attempt: { id: "a1" } },
      entry: { agentId: "lea" },
    });
  });

  it("sa fin aussi : le résultat est enregistré", () => {
    const done = { type: "completed", ...by, result: "ok", resultTruncated: false, usage } as const;
    expect(apply(elsewhere, done)).toMatchObject({
      task: { status: "review", agentId: "lea", result: "ok", failure: null },
      entry: { agentId: "lea" },
    });
  });

  it("jamais pour une tâche confiée à un agent, d'un autre bureau, ou qui ne tourne pas ailleurs", () => {
    const started = { type: "started", ...by } as const;
    expect(apply({ ...elsewhere, groupId: null }, started)).toEqual({ outcome: "ignored" });
    expect(apply(elsewhere, started, { ...lea, officeId: "office-2" })).toEqual({
      outcome: "ignored",
    });
    expect(apply({ ...elsewhere, failure: null }, started)).toEqual({ outcome: "ignored" });
  });

  it("le journal garde l'agent dont la session s'est arrêtée, même si la tâche retourne au groupe", () => {
    const limited = {
      type: "failed",
      taskId: "t1",
      agentId: "tom",
      attemptId: "a1",
      reason: "usage_limit",
      message: "x",
      usage: null,
    } as const;
    expect(apply(taken({ agentId: "tom", status: "in_progress" }), limited, tom)).toMatchObject({
      task: { agentId: null },
      entry: { agentId: "tom" },
    });
  });
});

describe("supprimer un groupe", () => {
  it("refusé en listant les tâches ouvertes qui lui sont confiées", () => {
    const open = [1, 2, 3, 4].map((n) => taskFixture({ title: `T${n}`, groupId: "devs" }));
    expect(ensureGroupDeletable(open)).toMatchObject({
      error: {
        code: "group_has_open_tasks",
        message: expect.stringContaining("« T1 », « T2 », « T3 » et 1 autre"),
      },
    });
    expect(ensureGroupDeletable([taskFixture({ status: "review" })])).toMatchObject({ ok: false });
  });

  it("permis sans tâche, ou si elles sont toutes terminées", () => {
    expect(ensureGroupDeletable([]).ok).toBe(true);
    expect(ensureGroupDeletable([taskFixture({ status: "done" })]).ok).toBe(true);
  });
});
