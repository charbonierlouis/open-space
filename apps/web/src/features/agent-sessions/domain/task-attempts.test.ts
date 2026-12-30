import { describe, expect, it } from "vitest";
import { applyToAttempts, type AttemptBoard } from "./task-attempts";
import type { SessionEvent } from "./session-events";

const started: SessionEvent = { type: "task_started", taskId: "t1", attemptId: "at1" };
const run = (events: SessionEvent[], from: AttemptBoard = {}) =>
  events.reduce(applyToAttempts, from);

describe("applyToAttempts", () => {
  it("retient la tentative annoncée au démarrage, jusqu'à la fin de la tâche", () => {
    expect(run([started])).toEqual({ t1: "at1" });
    expect(
      run([started, { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "completed" }]),
    ).toEqual({});
  });

  it("reprend les tentatives de l'instantané à la reconnexion", () => {
    const running = [
      { agentId: "a1", taskId: "t2", attemptId: "at2", activity: "thinking" as const },
    ];
    expect(run([started, { type: "snapshot", snapshot: { capacity: 3, running } }])).toEqual({
      t2: "at2",
    });
  });

  it("oublie tout quand la liaison est coupée", () => {
    expect(run([started, { type: "unlinked" }])).toEqual({});
  });

  it("garde le même tableau quand rien ne change", () => {
    const board = run([started]);
    expect(applyToAttempts(board, started)).toBe(board);
    expect(
      applyToAttempts(board, { type: "message", agentId: "a1", taskId: "t1", text: "x" }),
    ).toBe(board);
  });
});
