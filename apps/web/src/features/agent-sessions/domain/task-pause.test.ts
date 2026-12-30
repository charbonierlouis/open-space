import { describe, expect, it } from "vitest";
import { applyToAttempts } from "./task-attempts";
import { applyToJournals } from "./activity-journal";
import type { SessionEvent } from "./session-events";
import { applyToPauses, type PauseBoard } from "./task-pause";

const ref = { agentId: "a1", taskId: "t1", attemptId: "at1" };
const paused: SessionEvent = { type: "task_paused", ...ref };
const play = (...events: SessionEvent[]): PauseBoard => events.reduce(applyToPauses, {});
const requested = (command: "pause" | "resume"): SessionEvent => ({
  type: "task_control_requested",
  command,
  taskId: "t1",
});

describe("pause d'une tâche en direct (#423)", () => {
  it("suit la demande, la pause, la reprise", () => {
    expect(play(requested("pause"))).toEqual({ t1: { phase: "pausing" } });
    expect(play(requested("pause"), paused)).toEqual({ t1: { phase: "paused" } });
    expect(play(paused, requested("resume"))).toEqual({ t1: { phase: "resuming" } });
    expect(play(paused, requested("resume"), { type: "task_resumed", ...ref })).toEqual({});
  });

  it("un refus ramène à l'état d'avant, avec son motif", () => {
    const refused = (command: "pause" | "resume", reason: "task_finished" | "capacity_reached") =>
      ({ type: "task_control_rejected", command, taskId: "t1", reason }) as const;
    expect(play(requested("pause"), refused("pause", "task_finished"))).toEqual({
      t1: { phase: "working", rejection: { command: "pause", reason: "task_finished" } },
    });
    expect(play(paused, requested("resume"), refused("resume", "capacity_reached"))).toEqual({
      t1: { phase: "paused", rejection: { command: "resume", reason: "capacity_reached" } },
    });
  });

  it("une reprise qui n'est pas partie rétablit la pause, sauf si la tâche a repris entre-temps", () => {
    const failed: SessionEvent = { type: "task_resume_failed", taskId: "t1", message: "Complet." };
    expect(play(paused, requested("resume"), failed)).toEqual({
      t1: { phase: "paused", message: "Complet." },
    });
    expect(play(paused, { type: "task_resumed", ...ref }, failed)).toEqual({});
  });

  it("la fin de la tâche et la perte du lien l'effacent ; l'instantané la rétablit", () => {
    expect(play(paused, { ...ref, type: "task_finished", outcome: "failed" })).toEqual({});
    expect(play(paused, { type: "unlinked" })).toEqual({});
    expect(
      play({ type: "snapshot", snapshot: { capacity: 1, running: [], paused: [ref] } }),
    ).toEqual({ t1: { phase: "paused" } });
  });

  it("on peut encore écrire à un agent en pause après un rechargement", () => {
    expect(
      applyToAttempts(
        {},
        { type: "snapshot", snapshot: { capacity: 1, running: [], paused: [ref] } },
      ),
    ).toEqual({ t1: "at1" });
  });

  it("le journal note la pause une seule fois, puis la reprise", () => {
    const events: SessionEvent[] = [paused, paused, { type: "task_resumed", ...ref }];
    const board = events.reduce((known, event) => applyToJournals(known, event, 1), {});
    expect(board).toMatchObject({ a1: { entries: [{ kind: "paused" }, { kind: "resumed" }] } });
  });
});

describe("reprise refusée parce que la tâche tourne déjà (#423)", () => {
  it("ne la montre pas en pause", () => {
    const board = applyToPauses(
      { t1: { phase: "resuming" } },
      { type: "task_control_rejected", command: "resume", taskId: "t1", reason: "not_paused" },
    );
    expect(board.t1?.phase).toBe("working");
  });
});
