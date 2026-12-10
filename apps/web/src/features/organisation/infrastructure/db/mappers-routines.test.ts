import { describe, expect, it } from "vitest";
import { routineFixture, taskFixture } from "../../../../testing/organisation-fixtures";
import { fromRoutine, fromTask, toRoutine, toTask } from "./mappers";

describe("routine (entité ⇄ ligne)", () => {
  it("écrit le destinataire dans des colonnes distinctes et relit la même routine", () => {
    for (const assignee of [
      { kind: "agent", agentId: "11111111-1111-4111-8111-111111111111" },
      { kind: "ceo" },
      { kind: "workflow", workflowId: "default-review" },
    ] as const) {
      const routine = routineFixture({
        assignee,
        endsAt: 9_000,
        schedule: { kind: "weekly", days: [1, 3], time: { hour: 8, minute: 30 } },
      });
      const row = fromRoutine(routine);
      expect(row.assigneeKind).toBe(assignee.kind);
      expect(row.assigneeAgentId).toBe(assignee.kind === "agent" ? assignee.agentId : null);
      expect(row.assigneeWorkflowId).toBe(
        assignee.kind === "workflow" ? assignee.workflowId : null,
      );
      expect(row.nextDueAt).toEqual(new Date(1_000));
      expect(toRoutine(row)).toEqual(routine);
    }
  });

  it("garde les dates vides (fin, prochaine échéance) à null", () => {
    const routine = routineFixture({ endsAt: null, nextDueAt: null });
    const row = fromRoutine(routine);
    expect(row.endsAt).toBeNull();
    expect(row.nextDueAt).toBeNull();
    expect(toRoutine(row)).toMatchObject({ endsAt: null, nextDueAt: null });
  });

  it("échoue explicitement sur un état, une politique ou un destinataire inconnus en base", () => {
    const row = fromRoutine(routineFixture());
    expect(() => toRoutine({ ...row, status: "zombie" })).toThrow(/routine.*zombie/i);
    expect(() => toRoutine({ ...row, missedPolicy: "twice" })).toThrow(/twice/);
    expect(() => toRoutine({ ...row, assigneeKind: "robot" })).toThrow(/robot/);
    expect(() => toRoutine({ ...row, assigneeAgentId: null })).toThrow(/agent/i);
  });
});

describe("lien tâche → routine (entité ⇄ ligne)", () => {
  it("écrit routine, échéance et mode manuel dans leurs colonnes et les relit", () => {
    const task = taskFixture({
      routine: { routineId: "11111111-1111-4111-8111-111111111111", dueAt: 5_000, manual: true },
    });
    const row = fromTask(task);
    expect(row).toMatchObject({
      routineId: "11111111-1111-4111-8111-111111111111",
      routineDueAt: new Date(5_000),
      routineManual: true,
    });
    expect(toTask(row).routine).toEqual(task.routine);
  });

  it("sans routine : colonnes nulles, jamais manuel", () => {
    const row = fromTask(taskFixture());
    expect(row).toMatchObject({ routineId: null, routineDueAt: null, routineManual: false });
    expect(toTask(row).routine).toBeNull();
  });

  it("une ligne à moitié liée est un défaut de données", () => {
    const row = fromTask(taskFixture());
    expect(() => toTask({ ...row, routineId: "11111111-1111-4111-8111-111111111111" })).toThrow(
      /routine/i,
    );
  });
});
