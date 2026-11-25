import { describe, expect, it } from "vitest";
import type { TaskUsage } from "@open-space/shared/domain";
import {
  MAX_TASK_RESULT_LENGTH,
  approveTask,
  assignTask,
  completeTask,
  createTask,
  ensureTaskDeletable,
  failTask,
  rejectTask,
  reworkTask,
  resetTask,
  startTask,
  updateTask,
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
const ada = { id: "a1", officeId: "o1" };

const base = (override: Partial<Task> = {}): Task => ({
  id: "t1",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: "o1",
  agentId: "a1",
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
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
  it("crée une tâche à faire non affectée", () => {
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
      status: "todo",
      officeId: "o1",
      agentId: null,
      result: null,
      resultTruncated: false,
      failure: null,
      usage: null,
      createdAt: 7,
      updatedAt: 7,
    });
  });

  it("affecte un agent du même bureau", () => {
    const task = value(
      createTask({ id: "t", now: 1 }, { officeId: "o1", title: "x", description: "" }, ada),
    );
    expect(task.agentId).toBe("a1");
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
  it("affecte puis désaffecte", () => {
    const assigned = value(assignTask(base({ agentId: null }), ada, 5));
    expect(assigned).toMatchObject({ agentId: "a1", updatedAt: 5 });
    expect(value(assignTask(assigned, null, 6)).agentId).toBeNull();
  });

  it("refuse un agent d'un autre bureau", () => {
    expect(assignTask(base(), { id: "a2", officeId: "o2" }, 5)).toMatchObject({
      error: { code: "agent_not_in_office" },
    });
  });

  it("refuse hors du statut todo", () => {
    expect(assignTask(base({ status: "review" }), ada, 5)).toMatchObject({
      error: { code: "task_not_editable" },
    });
    expect(assignTask(base({ status: "done" }), null, 5).ok).toBe(false);
  });
});

describe("ensureTaskDeletable", () => {
  it("refuse une tâche en cours", () => {
    expect(ensureTaskDeletable(base({ status: "in_progress" }))).toMatchObject({
      error: { code: "task_in_progress" },
    });
  });
  it.each(["todo", "review", "done"] as const)("accepte en statut %s", (status) => {
    expect(ensureTaskDeletable(base({ status })).ok).toBe(true);
  });
});

describe("machine à états", () => {
  it("start : todo → in_progress, efface les traces précédentes", () => {
    const previous = base({
      result: "ancien",
      resultTruncated: true,
      usage,
      failure: { kind: "failed", reason: "max_turns", message: "m" },
    });
    expect(value(startTask(previous, ada, 20))).toMatchObject({
      status: "in_progress",
      result: null,
      resultTruncated: false,
      usage: null,
      failure: null,
      updatedAt: 20,
    });
  });

  it("start exige un agent affecté et identique, et le statut todo", () => {
    expect(startTask(base({ agentId: null }), ada, 2)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(startTask(base(), { id: "a2", officeId: "o1" }, 2).ok).toBe(false);
    expect(startTask(base({ status: "in_progress" }), ada, 2).ok).toBe(false);
  });

  it("start refuse un agent absent ou qui n'est plus dans le bureau de la tâche", () => {
    expect(startTask(base(), null, 2)).toMatchObject({ error: { code: "invalid_transition" } });
    expect(startTask(base(), { id: "a1", officeId: "o2" }, 2)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(startTask(base(), { id: "a1", officeId: null }, 2).ok).toBe(false);
  });

  it("complete : in_progress → review avec résultat et consommation", () => {
    const done = value(
      completeTask(
        base({ status: "in_progress" }),
        { agentId: "a1", result: "ok", resultTruncated: false, usage },
        30,
      ),
    );
    expect(done).toMatchObject({
      status: "review",
      result: "ok",
      resultTruncated: false,
      usage,
      updatedAt: 30,
    });
  });

  it("complete tronque le résultat à 8 000 caractères et le signale", () => {
    expect(MAX_TASK_RESULT_LENGTH).toBe(8000);
    const done = value(
      completeTask(
        base({ status: "in_progress" }),
        { agentId: "a1", result: "x".repeat(8001), resultTruncated: false, usage },
        30,
      ),
    );
    expect(done.result).toHaveLength(8000);
    expect(done.resultTruncated).toBe(true);
  });

  it("complete conserve l'indicateur de troncature du bridge", () => {
    const done = value(
      completeTask(
        base({ status: "in_progress" }),
        { agentId: "a1", result: "x", resultTruncated: true, usage },
        30,
      ),
    );
    expect(done.resultTruncated).toBe(true);
  });

  it("complete refuse une consommation invalide ou une mauvaise garde", () => {
    const running = base({ status: "in_progress" });
    const input = { agentId: "a1", result: "x", resultTruncated: false, usage };
    expect(completeTask(running, { ...input, usage: { ...usage, costUsd: -1 } }, 1)).toMatchObject({
      error: { code: "invalid", field: "usage" },
    });
    expect(
      completeTask(running, { ...input, usage: { ...usage, numTurns: Number.NaN } }, 1).ok,
    ).toBe(false);
    expect(
      completeTask(running, { ...input, usage: { ...usage, durationMs: Infinity } }, 1).ok,
    ).toBe(false);
    expect(completeTask(running, { ...input, agentId: "a2" }, 1)).toMatchObject({
      error: { code: "invalid_transition" },
    });
    expect(completeTask(base(), input, 1).ok).toBe(false);
  });

  it("fail : in_progress → todo avec échec (message tronqué) et consommation", () => {
    const failed = value(
      failTask(
        base({ status: "in_progress" }),
        { agentId: "a1", reason: "max_turns", message: "m".repeat(9000), usage },
        40,
      ),
    );
    expect(failed).toMatchObject({ status: "todo", usage, updatedAt: 40 });
    expect(failed.failure).toMatchObject({ kind: "failed", reason: "max_turns" });
    expect(failed.failure?.message).toHaveLength(8000);
  });

  it("fail sans consommation, refuse une consommation invalide et une mauvaise garde", () => {
    const running = base({ status: "in_progress" });
    const input = { agentId: "a1", reason: "interrupted" as const, message: "stop", usage: null };
    expect(value(failTask(running, input, 1)).usage).toBeNull();
    expect(failTask(running, { ...input, usage: { ...usage, inputTokens: -1 } }, 1)).toMatchObject({
      error: { field: "usage" },
    });
    expect(failTask(running, { ...input, agentId: "a2" }, 1).ok).toBe(false);
    expect(failTask(base(), input, 1).ok).toBe(false);
  });

  it("reject : todo → todo avec échec « rejected »", () => {
    const rejected = value(
      rejectTask(base(), { agentId: "a1", reason: "agent_busy", message: "occupé" }, 50),
    );
    expect(rejected).toMatchObject({
      status: "todo",
      failure: { kind: "rejected", reason: "agent_busy", message: "occupé" },
      updatedAt: 50,
    });
  });

  it("reject accepte un second refus de même contenu (nouvelle tentative légitime)", () => {
    const input = { agentId: "a1", reason: "agent_busy" as const, message: "occupé" };
    const rejected = value(rejectTask(base(), input, 50));
    expect(rejectTask(rejected, input, 51)).toMatchObject({
      ok: true,
      value: { failure: { kind: "rejected", reason: "agent_busy" }, updatedAt: 51 },
    });
  });

  it("reject refuse un autre agent, un autre statut", () => {
    const input = { agentId: "a1", reason: "agent_busy" as const, message: "occupé" };
    const rejected = value(rejectTask(base(), input, 50));
    expect(rejectTask(rejected, { ...input, message: "autre" }, 51).ok).toBe(true);
    expect(rejectTask(rejected, { ...input, reason: "capacity_reached" }, 51).ok).toBe(true);
    expect(rejectTask(base(), { ...input, agentId: "a2" }, 1).ok).toBe(false);
    expect(rejectTask(base({ status: "in_progress" }), input, 1).ok).toBe(false);
  });

  it("reject tronque le message", () => {
    const rejected = value(
      rejectTask(base(), { agentId: "a1", reason: "agent_busy", message: "m".repeat(9000) }, 1),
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

  it("rework : review → todo en conservant le résultat", () => {
    expect(value(reworkTask(base({ status: "review", result: "r" }), ada, 70))).toMatchObject({
      status: "todo",
      result: "r",
      agentId: "a1",
      updatedAt: 70,
    });
    expect(reworkTask(base(), ada, 1)).toMatchObject({ error: { code: "invalid_transition" } });
  });

  it("rework désaffecte la tâche quand l'agent a quitté le bureau de la tâche", () => {
    const review = base({ status: "review", result: "r" });
    expect(value(reworkTask(review, { id: "a1", officeId: "o2" }, 70))).toMatchObject({
      status: "todo",
      result: "r",
      agentId: null,
    });
    expect(value(reworkTask(review, { id: "a1", officeId: null }, 70)).agentId).toBeNull();
    expect(value(reworkTask(review, null, 70)).agentId).toBeNull();
  });

  it("rework d'une tâche sans agent la laisse sans agent", () => {
    const review = base({ status: "review", agentId: null });
    expect(value(reworkTask(review, null, 70))).toMatchObject({ status: "todo", agentId: null });
  });

  it("reset : in_progress → todo seulement", () => {
    expect(value(resetTask(base({ status: "in_progress" }), 80))).toMatchObject({
      status: "todo",
      updatedAt: 80,
    });
    expect(resetTask(base(), 1)).toMatchObject({ error: { code: "invalid_transition" } });
    expect(resetTask(base({ status: "review" }), 1).ok).toBe(false);
  });
});
