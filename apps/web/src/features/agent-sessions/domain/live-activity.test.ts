import { describe, expect, it } from "vitest";
import { applyToBoard, countWorkingAgents, type LiveBoard } from "./live-activity";
import type { SessionEvent } from "./session-events";

const status = (
  agentId: string,
  activity: "thinking" | "reading" | "idle" | "done",
  extra: { detail?: string; taskId?: string } = {},
): SessionEvent => ({ type: "status", agentId, activity, ...extra });

describe("applyToBoard", () => {
  it("crée l'activité d'un agent au premier statut avec tâche", () => {
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1_000);
    expect(board).toEqual({
      a1: { agentId: "a1", taskId: "t1", activity: "thinking", since: 1_000 },
    });
  });

  it("garde `since` tant que l'activité ne change pas, le remet à jour sinon", () => {
    let board = applyToBoard({}, status("a1", "reading", { taskId: "t1", detail: "a.ts" }), 1_000);
    board = applyToBoard(board, status("a1", "reading", { taskId: "t1", detail: "b.ts" }), 2_000);
    expect(board.a1).toMatchObject({ detail: "b.ts", since: 1_000 });
    board = applyToBoard(board, status("a1", "thinking", { taskId: "t1" }), 3_000);
    expect(board.a1).toMatchObject({ activity: "thinking", since: 3_000 });
    expect(board.a1!.detail).toBeUndefined();
  });

  it("garde le dernier message tant que la tâche est la même, l'oublie pour une autre tâche", () => {
    let board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1);
    board = applyToBoard(board, { type: "message", agentId: "a1", taskId: "t1", text: "Salut" }, 2);
    board = applyToBoard(board, status("a1", "reading", { taskId: "t1" }), 3);
    expect(board.a1!.lastMessage).toBe("Salut");
    board = applyToBoard(board, status("a1", "thinking", { taskId: "t2" }), 4);
    expect(board.a1!.lastMessage).toBeUndefined();
  });

  it("ignore un message d'un agent sans activité, ou d'une autre tâche", () => {
    const empty: LiveBoard = {};
    expect(
      applyToBoard(empty, { type: "message", agentId: "a1", taskId: "t1", text: "x" }, 1),
    ).toBe(empty);
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1);
    expect(
      applyToBoard(board, { type: "message", agentId: "a1", taskId: "t2", text: "x" }, 2),
    ).toBe(board);
  });

  it("remet l'agent à zéro quand le statut n'a plus de tâche (repos)", () => {
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1);
    expect(applyToBoard(board, status("a1", "idle"), 2)).toEqual({});
  });

  it("remet l'agent à zéro à la fin de sa tâche", () => {
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1);
    const done = applyToBoard(
      board,
      { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "completed" },
      2,
    );
    expect(done).toEqual({});
  });

  it("la fin d'une ancienne tâche ne remet pas à zéro la tâche suivante", () => {
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t2" }), 1);
    const same = applyToBoard(
      board,
      { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "failed" },
      2,
    );
    expect(same).toBe(board);
  });

  it("remplace tout le tableau par les sessions du snapshot", () => {
    const before = applyToBoard({}, status("a9", "thinking", { taskId: "t9" }), 1);
    const board = applyToBoard(
      before,
      {
        type: "snapshot",
        snapshot: {
          capacity: 3,
          running: [{ agentId: "a1", taskId: "t1", activity: "reading", detail: "x.ts" }],
        },
      },
      5,
    );
    expect(board).toEqual({
      a1: { agentId: "a1", taskId: "t1", activity: "reading", detail: "x.ts", since: 5 },
    });
  });

  it("vide le tableau quand l'ordinateur n'est plus relié", () => {
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1);
    expect(applyToBoard(board, { type: "unlinked" }, 2)).toEqual({});
  });

  it("ne change pas pour un outil, une demande ou sa résolution", () => {
    const board = applyToBoard({}, status("a1", "thinking", { taskId: "t1" }), 1);
    const tool: SessionEvent = {
      type: "tool",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Read",
    };
    expect(applyToBoard(board, tool, 2)).toBe(board);
  });

  it("ne modifie jamais le tableau reçu", () => {
    const board: LiveBoard = Object.freeze({});
    expect(() => applyToBoard(board, status("a1", "thinking", { taskId: "t1" }), 1)).not.toThrow();
    expect(board).toEqual({});
  });
});

describe("countWorkingAgents (barre du haut, #15)", () => {
  const board = (
    ...activities: Array<
      [string, "idle" | "done" | "error" | "reading" | "thinking" | "waiting_permission"]
    >
  ): LiveBoard =>
    Object.fromEntries(
      activities.map(([id, activity]) => [id, { agentId: id, taskId: "t", activity, since: 0 }]),
    );

  it("compte les agents qui réfléchissent, lisent, modifient, lancent ou attendent votre accord", () => {
    expect(
      countWorkingAgents(
        board(["a1", "reading"], ["a2", "thinking"], ["a3", "waiting_permission"], ["a4", "idle"]),
      ),
    ).toBe(3);
  });

  it("un agent qui a terminé ou en erreur ne travaille plus ; rien en direct : zéro", () => {
    expect(countWorkingAgents(board(["a1", "done"], ["a2", "error"]))).toBe(0);
    expect(countWorkingAgents({})).toBe(0);
  });
});
